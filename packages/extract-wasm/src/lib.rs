//! HTML → markdown / metadata / links for Flarecrawl.
//! Compiled to WASM for fast, memory-safe extraction on Cloudflare Workers.

use regex::Regex;
use scraper::{Html, Selector};
use serde::Serialize;
use std::collections::HashSet;
use url::Url;
use wasm_bindgen::prelude::*;

#[wasm_bindgen(start)]
pub fn init_panic_hook() {
    console_error_panic_hook::set_once();
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PageExtract {
    pub title: Option<String>,
    pub description: Option<String>,
    pub markdown: String,
    pub html: String,
    pub links: Vec<String>,
    pub images: Vec<String>,
    pub branding: serde_json::Value,
    pub text_length: usize,
    pub looks_like_spa: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PageMetadata {
    pub language: Option<String>,
    pub og_title: Option<String>,
    pub og_description: Option<String>,
    pub og_image: Option<String>,
    pub og_url: Option<String>,
    pub favicon: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct ChangeDiff {
    pub change_status: String,
    pub diff: String,
}

fn decode_entities(value: &str) -> String {
    value
        .replace("&nbsp;", " ")
        .replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
}

fn collapse_ws(value: &str) -> String {
    let re_spaces = Regex::new(r"[ \t]+").unwrap();
    let re_newlines = Regex::new(r"\n{3,}").unwrap();
    re_newlines
        .replace_all(&re_spaces.replace_all(value, " "), "\n\n")
        .trim()
        .to_string()
}

fn resolve_url(base_url: &str, href: &str) -> Option<String> {
    if href.starts_with("javascript:")
        || href.starts_with("mailto:")
        || href.starts_with('#')
    {
        return None;
    }
    Url::parse(base_url)
        .ok()
        .and_then(|base| base.join(href).ok())
        .map(|u| u.to_string())
}

fn meta_content(document: &Html, property: &str) -> Option<String> {
    let selector = Selector::parse("meta").ok()?;
    for el in document.select(&selector) {
        let prop = el.value().attr("property").or_else(|| el.value().attr("name"));
        if prop == Some(property) {
            if let Some(content) = el.value().attr("content") {
                return Some(content.to_string());
            }
        }
        // content before property/name
        if let (Some(content), Some(p)) = (el.value().attr("content"), prop) {
            if p == property {
                return Some(content.to_string());
            }
        }
    }
    // attribute order fallback via regex
    let escaped = regex::escape(property);
    let re1 = Regex::new(&format!(
        r#"(?i)<meta[^>]+(?:property|name)=["']{escaped}["'][^>]+content=["']([^"']*)["']"#
    ))
    .ok()?;
    if let Some(caps) = re1.captures(&document.html()) {
        return caps.get(1).map(|m| m.as_str().to_string());
    }
    let re2 = Regex::new(&format!(
        r#"(?i)<meta[^>]+content=["']([^"']*)["'][^>]+(?:property|name)=["']{escaped}["']"#
    ))
    .ok()?;
    re2.captures(&document.html())
        .and_then(|c| c.get(1))
        .map(|m| m.as_str().to_string())
}

fn strip_noise_html(html: &str) -> String {
    let script_re = Regex::new(r"(?is)<script[\s\S]*?</script>").unwrap();
    let style_re = Regex::new(r"(?is)<style[\s\S]*?</style>").unwrap();
    let comment_re = Regex::new(r"(?s)<!--[\s\S]*?-->").unwrap();
    let mut s = comment_re.replace_all(html, "").into_owned();
    s = script_re.replace_all(&s, "").into_owned();
    style_re.replace_all(&s, "").into_owned()
}

pub fn html_to_markdown_inner(html: &str) -> String {
    let cleaned = strip_noise_html(html);
    let converter = htmd::HtmlToMarkdown::builder()
        .skip_tags(vec![
            "script", "style", "noscript", "iframe", "svg", "nav", "footer", "aside",
        ])
        .build();
    let md = converter
        .convert(&cleaned)
        .unwrap_or_else(|_| cleaned.clone());
    // Preserve fenced code / tables spacing from htmd; only collapse excess blanks.
    let re_newlines = Regex::new(r"\n{3,}").unwrap();
    re_newlines
        .replace_all(&decode_entities(&md), "\n\n")
        .trim()
        .to_string()
}

pub fn extract_links_inner(html: &str, base_url: &str) -> Vec<String> {
    let document = Html::parse_document(html);
    let selector = match Selector::parse("a[href]") {
        Ok(s) => s,
        Err(_) => return vec![],
    };
    let mut out = Vec::new();
    let mut seen = HashSet::new();
    for el in document.select(&selector) {
        if let Some(href) = el.value().attr("href") {
            if let Some(resolved) = resolve_url(base_url, href) {
                if seen.insert(resolved.clone()) {
                    out.push(resolved);
                }
            }
        }
    }
    out
}

pub fn extract_images_inner(html: &str, base_url: &str) -> Vec<String> {
    let document = Html::parse_document(html);
    let mut out = Vec::new();
    let mut seen = HashSet::new();

    if let Ok(sel) = Selector::parse("img[src], img[data-src]") {
        for el in document.select(&sel) {
            let src = el
                .value()
                .attr("src")
                .or_else(|| el.value().attr("data-src"));
            if let Some(src) = src {
                if src.starts_with("data:") {
                    continue;
                }
                if let Some(resolved) = resolve_url(base_url, src) {
                    if seen.insert(resolved.clone()) {
                        out.push(resolved);
                    }
                }
            }
        }
    }

    if let Some(og) = meta_content(&document, "og:image") {
        if let Some(resolved) = resolve_url(base_url, &og) {
            if seen.insert(resolved.clone()) {
                out.insert(0, resolved);
            }
        }
    }
    out
}

pub fn extract_branding_inner(html: &str) -> serde_json::Value {
    let document = Html::parse_document(html);
    let theme = meta_content(&document, "theme-color");
    let tile = document
        .html()
        .lines()
        .find_map(|_| meta_content(&document, "msapplication-TileColor"));

    let font_re = Regex::new(r"(?i)font-family:\s*([^;}{]+)").unwrap();
    let fonts: Vec<String> = font_re
        .captures(html)
        .map(|c| {
            vec![c
                .get(1)
                .map(|m| m.as_str().replace(['\'', '"'], "").trim().to_string())
                .unwrap_or_default()]
        })
        .unwrap_or_default();

    let color_re = Regex::new(r"#([0-9a-fA-F]{6})\b").unwrap();
    let mut palette = Vec::new();
    let mut seen = HashSet::new();
    for caps in color_re.captures_iter(html).take(8) {
        if let Some(hex) = caps.get(1) {
            let color = format!("#{}", hex.as_str());
            if seen.insert(color.clone()) {
                palette.push(color);
            }
        }
    }

    serde_json::json!({
        "colorScheme": theme.or(tile),
        "palette": palette,
        "fonts": fonts,
    })
}

fn json_ld_items(parsed: &serde_json::Value) -> Vec<&serde_json::Value> {
    if parsed.is_array() {
        return parsed.as_array().unwrap().iter().collect();
    }
    if let Some(graph) = parsed.get("@graph").and_then(|g| g.as_array()) {
        return graph.iter().collect();
    }
    vec![parsed]
}

pub fn extract_product_inner(html: &str) -> Option<serde_json::Value> {
    let re = Regex::new(
        r#"(?i)<script[^>]*type=["']application/ld\+json["'][^>]*>([\s\S]*?)</script>"#,
    )
    .ok()?;

    for caps in re.captures_iter(html) {
        let json_str = caps.get(1)?.as_str();
        let parsed: serde_json::Value = match serde_json::from_str(json_str) {
            Ok(v) => v,
            Err(_) => continue,
        };
        for item in json_ld_items(&parsed) {
            let obj = item.as_object()?;
            let type_val = obj.get("@type");
            let types: Vec<String> = match type_val {
                Some(serde_json::Value::Array(arr)) => arr
                    .iter()
                    .filter_map(|v| v.as_str().map(String::from))
                    .collect(),
                Some(serde_json::Value::String(s)) => vec![s.clone()],
                _ => vec![String::new()],
            };
            if !types.iter().any(|t| t == "Product") {
                continue;
            }
            let brand = obj.get("brand").map(|b| {
                if let Some(name) = b.get("name") {
                    name.clone()
                } else {
                    b.clone()
                }
            });
            return Some(serde_json::json!({
                "name": obj.get("name"),
                "description": obj.get("description"),
                "sku": obj.get("sku"),
                "brand": brand,
                "image": obj.get("image"),
                "offers": obj.get("offers"),
            }));
        }
    }

    let document = Html::parse_document(html);
    let name = meta_content(&document, "og:title")
        .or_else(|| meta_content(&document, "twitter:title"));
    let price = meta_content(&document, "product:price:amount")
        .or_else(|| meta_content(&document, "og:price:amount"));
    if name.is_none() && price.is_none() {
        return None;
    }
    Some(serde_json::json!({
        "name": name,
        "price": price,
        "currency": meta_content(&document, "product:price:currency"),
        "image": meta_content(&document, "og:image"),
    }))
}

pub fn extract_menu_inner(html: &str, base_url: &str) -> Option<serde_json::Value> {
    let re = Regex::new(r"(?i)<nav\b[^>]*>([\s\S]*?)</nav>").ok()?;
    let nav = re.captures(html)?.get(1)?.as_str();
    let items = extract_links_inner(nav, base_url);
    if items.is_empty() {
        None
    } else {
        Some(serde_json::json!({ "items": items.into_iter().take(40).collect::<Vec<_>>() }))
    }
}

pub fn extract_highlights_inner(markdown: &str, query: Option<&str>, limit: usize) -> Option<String> {
    let hay = Regex::new(r"\s+")
        .unwrap()
        .replace_all(markdown, " ")
        .trim()
        .to_string();
    if hay.is_empty() {
        return None;
    }
    let Some(q) = query.map(str::trim).filter(|s| !s.is_empty()) else {
        return Some(hay.chars().take(600).collect());
    };
    let terms: Vec<String> = q
        .to_lowercase()
        .split_whitespace()
        .filter(|t| t.len() > 2)
        .map(String::from)
        .collect();

    // Rust `regex` has no lookbehind; split on sentence terminators instead.
    let sentence_re = Regex::new(r"[.!?]+\s+").unwrap();
    let sentences: Vec<&str> = sentence_re.split(&hay).collect();
    let mut scored: Vec<(usize, &str)> = sentences
        .iter()
        .map(|s| {
            let lower = s.to_lowercase();
            let score = terms.iter().filter(|t| lower.contains(t.as_str())).count();
            (score, *s)
        })
        .filter(|(score, _)| *score > 0)
        .collect();
    scored.sort_by(|a, b| b.0.cmp(&a.0));
    let picked: Vec<String> = scored
        .into_iter()
        .take(limit)
        .map(|(_, s)| s.trim().to_string())
        .collect();
    if picked.is_empty() {
        Some(hay.chars().take(400).collect())
    } else {
        Some(picked.join(" "))
    }
}

pub fn extract_page_metadata_inner(html: &str, base_url: &str) -> PageMetadata {
    let document = Html::parse_document(html);
    let lang_re = Regex::new(r#"(?i)<html[^>]+lang=["']([^"']+)["']"#).unwrap();
    let language = lang_re
        .captures(html)
        .and_then(|c| c.get(1))
        .map(|m| m.as_str().to_string());

    let icon_re = Regex::new(
        r#"(?i)<link[^>]+rel=["'](?:shortcut icon|icon)["'][^>]+href=["']([^"']+)["']"#,
    )
    .unwrap();
    let favicon = icon_re
        .captures(html)
        .and_then(|c| c.get(1))
        .and_then(|m| resolve_url(base_url, m.as_str()).or_else(|| Some(m.as_str().to_string())));

    PageMetadata {
        language,
        og_title: meta_content(&document, "og:title"),
        og_description: meta_content(&document, "og:description"),
        og_image: meta_content(&document, "og:image"),
        og_url: meta_content(&document, "og:url"),
        favicon,
    }
}

pub fn strip_chrome_inner(html: &str) -> String {
    extract_main_content_inner(html)
}

/// Density-based main content (Readability-style heuristics).
/// Prefer semantic landmarks; else score blocks by text density, class/id
/// weights, and penalize link-heavy / chrome-like regions.
pub fn extract_main_content_inner(html: &str) -> String {
    let document = Html::parse_document(html);
    for sel in [
        "article",
        "main",
        "[role=main]",
        "#content",
        "#main-content",
        ".content",
        ".post",
        ".article",
        ".entry-content",
        ".post-content",
        ".markdown-body",
    ] {
        if let Ok(selector) = Selector::parse(sel) {
            if let Some(el) = document.select(&selector).next() {
                let inner = el.html();
                if text_len(&inner) >= 80 {
                    return strip_chrome_tags(&inner);
                }
            }
        }
    }

    let chrome_hint = Regex::new(
        r"(?i)(nav|menu|sidebar|footer|header|cookie|consent|newsletter|promo|banner|share|social|comment|advert|ads?|modal|popup|related|recommend)",
    )
    .unwrap();
    let content_hint =
        Regex::new(r"(?i)(article|content|post|entry|story|markdown|body|main|read)").unwrap();
    let p_re = Regex::new(r"(?i)<p\b").unwrap();

    let mut best_html = String::new();
    let mut best_score = f64::MIN;
    if let Ok(selector) = Selector::parse("body *") {
        for el in document.select(&selector) {
            let name = el.value().name().to_ascii_lowercase();
            if !matches!(
                name.as_str(),
                "div" | "section" | "article" | "main" | "td" | "blockquote"
            ) {
                continue;
            }
            let id_class = format!(
                "{} {}",
                el.value().id().unwrap_or(""),
                el.value().attr("class").unwrap_or("")
            )
            .to_ascii_lowercase();
            if chrome_hint.is_match(&id_class) {
                continue;
            }
            let block = el.html();
            let chars = text_len(&block) as f64;
            if chars < 80.0 {
                continue;
            }
            let links = extract_links_inner(&block, "https://example.com/").len() as f64;
            let commas = block.matches(',').count() as f64;
            let paragraphs = p_re.find_iter(&block).count() as f64;
            let link_density = if chars > 0.0 {
                (links * 25.0) / chars
            } else {
                1.0
            };
            let mut score = chars.sqrt() * 1.5 + commas + paragraphs * 8.0 - links * 35.0;
            score *= 1.0 - link_density.min(0.9);
            if content_hint.is_match(&id_class) {
                score += 40.0;
            }
            if score > best_score {
                best_score = score;
                best_html = block;
            }
        }
    }
    if !best_html.is_empty() {
        return strip_chrome_tags(&best_html);
    }
    strip_chrome_tags(html)
}

fn text_len(html: &str) -> usize {
    let re = Regex::new(r"<[^>]+>").unwrap();
    collapse_ws(&re.replace_all(html, " ")).chars().count()
}

fn strip_chrome_tags(html: &str) -> String {
    let mut out = html.to_string();
    for tag in ["nav", "footer", "header", "aside", "form", "script", "style", "noscript"] {
        let re = Regex::new(&format!(r"(?is)<{tag}\b[^>]*>[\s\S]*?</{tag}>")).unwrap();
        out = re.replace_all(&out, "").into_owned();
    }
    out
}

pub fn strip_boilerplate_inner(html: &str) -> String {
    let mut out = strip_chrome_inner(html);
    let re = Regex::new(r#"(?i)id=["'][^"']*(cookie|consent|newsletter|share|comment)[^"']*["'][\s\S]*?</\w+>"#)
        .unwrap();
    out = re.replace_all(&out, "").into_owned();
    out
}

pub fn redact_pii_inner(text: &str) -> String {
    let email_re =
        Regex::new(r"(?i)\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b").unwrap();
    let phone_re = Regex::new(r"\b\+?\d[\d\s().-]{8,}\d\b").unwrap();
    let step1 = email_re.replace_all(text, "[EMAIL]");
    phone_re.replace_all(&step1, "[PHONE]").into_owned()
}

fn parse_css_selector(raw: &str) -> Option<Selector> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    if let Ok(sel) = Selector::parse(trimmed) {
        return Some(sel);
    }
    // Firecrawl clients sometimes send bare tag names; keep a safe fallback.
    let tag: String = trimmed
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .collect();
    if tag.is_empty() {
        return None;
    }
    Selector::parse(&tag).ok()
}

pub fn filter_tags_inner(html: &str, include: &[String], exclude: &[String]) -> String {
    let mut out = html.to_string();
    if !include.is_empty() {
        let document = Html::parse_document(&out);
        let mut parts = Vec::new();
        for sel_str in include {
            let Some(sel) = parse_css_selector(sel_str) else {
                continue;
            };
            for el in document.select(&sel) {
                parts.push(el.html());
            }
        }
        if !parts.is_empty() {
            out = parts.join("\n");
        }
    }
    for sel_str in exclude {
        let Some(sel) = parse_css_selector(sel_str) else {
            continue;
        };
        let document = Html::parse_document(&out);
        let mut removals: Vec<String> = document.select(&sel).map(|el| el.html()).collect();
        removals.sort_by_key(|s| std::cmp::Reverse(s.len()));
        for chunk in removals {
            if let Some(idx) = out.find(&chunk) {
                out.replace_range(idx..idx + chunk.len(), "");
            }
        }
    }
    out
}

pub fn strip_base64_images_inner(html: &str) -> String {
    let re = Regex::new(r#"(?i)src=["']data:image/[^"']+["']"#).unwrap();
    re.replace_all(html, r#"src="""#).into_owned()
}

pub fn extract_attributes_inner(
    html: &str,
    selectors: &[(String, String)],
) -> serde_json::Value {
    let document = Html::parse_document(html);
    let mut out = serde_json::Map::new();
    for (selector, attribute) in selectors {
        let Some(sel) = parse_css_selector(selector) else {
            continue;
        };
        let mut values = Vec::new();
        for el in document.select(&sel) {
            if let Some(value) = el.value().attr(attribute) {
                values.push(value.to_string());
            }
        }
        out.insert(
            format!("{selector}@{attribute}"),
            serde_json::Value::Array(values.into_iter().map(serde_json::Value::String).collect()),
        );
    }
    serde_json::Value::Object(out)
}

pub fn summarize_markdown_inner(markdown: &str, max: usize) -> String {
    let heading_re = Regex::new(r"(?m)^#+\s+").unwrap();
    let text = heading_re.replace_all(markdown, "").trim().to_string();
    if text.chars().count() <= max {
        text
    } else {
        format!("{}…", text.chars().take(max).collect::<String>().trim())
    }
}

pub fn simple_diff_inner(previous: &str, next: &str) -> ChangeDiff {
    if previous == next {
        return ChangeDiff {
            change_status: "unchanged".to_string(),
            diff: String::new(),
        };
    }
    let prev_lines: Vec<&str> = previous.lines().collect();
    let next_lines: Vec<&str> = next.lines().collect();
    let removed: Vec<String> = prev_lines
        .iter()
        .filter(|l| !next_lines.contains(l))
        .take(40)
        .map(|l| format!("- {l}"))
        .collect();
    let added: Vec<String> = next_lines
        .iter()
        .filter(|l| !prev_lines.contains(l))
        .take(40)
        .map(|l| format!("+ {l}"))
        .collect();
    let mut diff = removed;
    diff.extend(added);
    ChangeDiff {
        change_status: "changed".to_string(),
        diff: diff.join("\n"),
    }
}

pub fn extract_page_inner(html: &str, base_url: &str) -> PageExtract {
    let document = Html::parse_document(html);
    let title = document
        .select(&Selector::parse("title").unwrap())
        .next()
        .map(|el| collapse_ws(&decode_entities(&el.text().collect::<String>())));
    let description = meta_content(&document, "description").map(|d| collapse_ws(&decode_entities(&d)));
    let markdown = html_to_markdown_inner(html);
    let links = extract_links_inner(html, base_url);
    let text_length = markdown.len();
    let looks_like_spa = text_length < 80
        && (Regex::new(r#"(?i)id=["'](app|root|__next)["']"#)
            .unwrap()
            .is_match(html)
            || html.to_ascii_lowercase().contains("<noscript>"));

    PageExtract {
        title,
        description,
        markdown: markdown.clone(),
        html: html.to_string(),
        links,
        images: extract_images_inner(html, base_url),
        branding: extract_branding_inner(html),
        text_length,
        looks_like_spa,
    }
}

pub fn content_score_inner(extract: &PageExtract, status_code: u16) -> f64 {
    if status_code >= 400 {
        return 0.0;
    }
    if extract.looks_like_spa {
        return 0.15;
    }
    if extract.text_length < 40 {
        return 0.2;
    }
    if extract.text_length < 200 {
        return 0.55;
    }
    0.9
}

fn to_js<T: Serialize>(value: &T) -> Result<JsValue, JsValue> {
    serde_wasm_bindgen::to_value(value).map_err(|e| JsValue::from_str(&e.to_string()))
}

#[wasm_bindgen]
pub fn html_to_markdown(html: &str) -> String {
    html_to_markdown_inner(html)
}

#[wasm_bindgen]
pub fn extract_page(html: &str, base_url: &str) -> Result<JsValue, JsValue> {
    to_js(&extract_page_inner(html, base_url))
}

#[wasm_bindgen]
pub fn extract_links(html: &str, base_url: &str) -> Result<JsValue, JsValue> {
    to_js(&extract_links_inner(html, base_url))
}

#[wasm_bindgen]
pub fn extract_images(html: &str, base_url: &str) -> Result<JsValue, JsValue> {
    to_js(&extract_images_inner(html, base_url))
}

#[wasm_bindgen]
pub fn extract_branding(html: &str) -> Result<JsValue, JsValue> {
    to_js(&extract_branding_inner(html))
}

#[wasm_bindgen]
pub fn extract_product(html: &str) -> Result<JsValue, JsValue> {
    Ok(extract_product_inner(html).map_or(JsValue::NULL, |v| to_js(&v).unwrap_or(JsValue::NULL)))
}

#[wasm_bindgen]
pub fn extract_menu(html: &str, base_url: &str) -> Result<JsValue, JsValue> {
    Ok(extract_menu_inner(html, base_url).map_or(JsValue::NULL, |v| to_js(&v).unwrap_or(JsValue::NULL)))
}

#[wasm_bindgen]
pub fn extract_highlights(markdown: &str, query: Option<String>, limit: Option<usize>) -> Option<String> {
    extract_highlights_inner(markdown, query.as_deref(), limit.unwrap_or(4))
}

#[wasm_bindgen]
pub fn extract_page_metadata(html: &str, base_url: &str) -> Result<JsValue, JsValue> {
    to_js(&extract_page_metadata_inner(html, base_url))
}

#[wasm_bindgen]
pub fn strip_chrome(html: &str) -> String {
    strip_chrome_inner(html)
}

#[wasm_bindgen]
pub fn strip_boilerplate(html: &str) -> String {
    strip_boilerplate_inner(html)
}

#[wasm_bindgen]
pub fn redact_pii(text: &str) -> String {
    redact_pii_inner(text)
}

#[wasm_bindgen]
pub fn strip_base64_images(html: &str) -> String {
    strip_base64_images_inner(html)
}

#[wasm_bindgen]
pub fn summarize_markdown(markdown: &str, max: Option<usize>) -> String {
    summarize_markdown_inner(markdown, max.unwrap_or(800))
}

#[wasm_bindgen]
pub fn simple_diff(previous: &str, next: &str) -> Result<JsValue, JsValue> {
    to_js(&simple_diff_inner(previous, next))
}

#[wasm_bindgen]
pub fn content_score(text_length: usize, looks_like_spa: bool, status_code: u16) -> f64 {
    if status_code >= 400 {
        return 0.0;
    }
    if looks_like_spa {
        return 0.15;
    }
    if text_length < 40 {
        return 0.2;
    }
    if text_length < 200 {
        return 0.55;
    }
    0.9
}

#[wasm_bindgen]
pub fn filter_tags(html: &str, include: JsValue, exclude: JsValue) -> String {
    let include: Vec<String> = serde_wasm_bindgen::from_value(include).unwrap_or_default();
    let exclude: Vec<String> = serde_wasm_bindgen::from_value(exclude).unwrap_or_default();
    filter_tags_inner(html, &include, &exclude)
}

#[wasm_bindgen]
pub fn extract_attributes(html: &str, selectors: JsValue) -> Result<JsValue, JsValue> {
    let pairs: Vec<(String, String)> = serde_wasm_bindgen::from_value(selectors)
        .map_err(|e| JsValue::from_str(&e.to_string()))?;
    to_js(&extract_attributes_inner(html, &pairs))
}

#[cfg(test)]
mod tests {
    use super::*;

    const HTML: &str = r#"<!doctype html>
<html>
  <head>
    <title>Docs</title>
    <meta name="description" content="Product docs">
  </head>
  <body>
    <h1>Hello</h1>
    <p>Readable paragraph about the product.</p>
    <a href="/guide">Guide</a>
    <script>window.__APP__=1</script>
  </body>
</html>"#;

    #[test]
    fn pulls_title_links_and_markdown() {
        let page = extract_page_inner(HTML, "https://example.com/");
        assert_eq!(page.title.as_deref(), Some("Docs"));
        assert_eq!(page.description.as_deref(), Some("Product docs"));
        assert!(page.markdown.contains("Hello"));
        assert!(page.links.contains(&"https://example.com/guide".to_string()));
        assert!(page.images.is_empty());
        assert!(!page.looks_like_spa);
    }

    #[test]
    fn strips_scripts_from_markdown() {
        assert!(!html_to_markdown_inner(HTML).contains("window.__APP__"));
    }

    #[test]
    fn spa_shell_scores_low() {
        let spa = extract_page_inner(
            r#"<div id="root"></div><noscript>enable js</noscript>"#,
            "https://example.com/",
        );
        assert!(spa.looks_like_spa);
        assert!(content_score_inner(&spa, 200) < 0.5);
    }

    #[test]
    fn json_ld_product() {
        let html = r#"<script type="application/ld+json">{"@type":"Product","name":"Widget","sku":"W1"}</script>"#;
        let product = extract_product_inner(html).unwrap();
        assert_eq!(product.get("name").and_then(|v| v.as_str()), Some("Widget"));
    }

    #[test]
    fn strip_chrome_removes_nav_without_panicking() {
        let html = r#"<nav><a href="/">Home</a></nav><main><p>Body text that is long enough to keep as main content for scoring purposes here.</p></main><footer>f</footer>"#;
        let out = strip_chrome_inner(html);
        assert!(!out.contains("<nav"));
        assert!(!out.contains("<footer"));
        assert!(out.contains("Body text"));
    }

    #[test]
    fn main_content_prefers_article() {
        let html = r#"<html><body>
          <nav><a href="/">Home</a><a href="/a">A</a><a href="/b">B</a></nav>
          <article><h1>Title</h1><p>This is the primary article body with enough characters to qualify as main content for the extractor heuristics.</p></article>
          <footer>© 2026</footer>
        </body></html>"#;
        let out = extract_main_content_inner(html);
        assert!(out.contains("primary article"));
        assert!(!out.contains("<nav"));
    }
}

#[cfg(test)]
mod css_filter_tests {
    use super::*;

    #[test]
    fn css_include_exclude_and_attributes() {
        let html = r#"<div class="keep"><p id="x" data-id="1">A</p></div><nav class="chrome">N</nav>"#;
        let kept = filter_tags_inner(html, &[".keep".into()], &[".chrome".into()]);
        assert!(kept.contains("A"), "kept={kept}");
        assert!(!kept.contains("chrome"), "kept={kept}");
        let attrs = extract_attributes_inner(html, &[("p#x".into(), "data-id".into())]);
        assert_eq!(attrs["p#x@data-id"], serde_json::json!(["1"]));
    }
}
