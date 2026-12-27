use std::fs;
use std::path::Path;

use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};

use super::scan::resolve_shortcut_metadata;
#[cfg(test)]
use super::scan::resolve_shortcut_target;

#[cfg(windows)]
use super::*;

const MAX_ICON_DIM: u32 = 96;

pub(super) fn normalize_shell_appsfolder_path(path: &str) -> Option<String> {
    let trimmed = path.trim();
    let prefix = "shell:appsfolder";
    if trimmed.len() <= prefix.len() {
        return None;
    }
    if !trimmed[..prefix.len()].eq_ignore_ascii_case(prefix) {
        return None;
    }
    let after = &trimmed[prefix.len()..];
    if !after.starts_with('\\') && !after.starts_with('/') {
        return None;
    }
    let inner = after.trim_start_matches(['\\', '/']).trim();
    if inner.is_empty() {
        return None;
    }
    Some(format!(r"shell:AppsFolder\{inner}"))
}

pub(super) fn extract_shell_appsfolder_local_path(path: &str) -> Option<&str> {
    let trimmed = path.trim();
    let prefix = "shell:appsfolder";
    if trimmed.len() <= prefix.len() {
        return None;
    }
    if !trimmed[..prefix.len()].eq_ignore_ascii_case(prefix) {
        return None;
    }
    let rest = &trimmed[prefix.len()..];
    let after_sep = rest.strip_prefix('\\').or_else(|| rest.strip_prefix('/'))?;
    let trimmed_once = after_sep.trim();
    let is_unc = trimmed_once.starts_with("\\\\");
    if is_unc {
        return Some(trimmed_once);
    }
    let inner = trimmed_once.trim_start_matches(['\\', '/']).trim();
    let inner_bytes = inner.as_bytes();
    let is_drive = inner_bytes.len() >= 3
        && inner_bytes[0].is_ascii_alphabetic()
        && inner_bytes[1] == b':'
        && (inner_bytes[2] == b'\\' || inner_bytes[2] == b'/');
    is_drive.then_some(inner)
}

pub(super) fn expand_env_vars(input: &str) -> String {
    if !input.contains('%') {
        return input.to_string();
    }
    let mut out = String::with_capacity(input.len());
    let mut rest = input;
    while let Some(start) = rest.find('%') {
        out.push_str(&rest[..start]);
        let after_start = &rest[start + 1..];
        let Some(end) = after_start.find('%') else {
            out.push_str(&rest[start..]);
            return out;
        };
        let var_name = &after_start[..end];
        if var_name.is_empty() {
            out.push('%');
        } else if let Some(val) = lookup_env_case_insensitive(var_name) {
            out.push_str(&val);
        } else {
            out.push('%');
            out.push_str(var_name);
            out.push('%');
        }
        rest = &after_start[end + 1..];
    }
    out.push_str(rest);
    out
}

fn lookup_env_case_insensitive(name: &str) -> Option<String> {
    if let Ok(value) = std::env::var(name) {
        return Some(value);
    }
    std::env::vars()
        .find(|(key, _)| key.eq_ignore_ascii_case(name))
        .map(|(_, value)| value)
}

pub(super) fn parse_url_icon(path: &str) -> Option<(String, i32)> {
    let text = fs::read_to_string(path).ok()?;
    let mut icon_file: Option<String> = None;
    let mut icon_index: i32 = 0;
    for raw_line in text.lines() {
        let line = raw_line.trim();
        let Some((key, value)) = line.split_once('=') else {
            continue;
        };
        let key = key.trim();
        let value = value.trim();
        if key.eq_ignore_ascii_case("IconFile") && !value.is_empty() {
            icon_file = Some(expand_env_vars(value));
        } else if key.eq_ignore_ascii_case("IconIndex") {
            if let Ok(parsed) = value.parse::<i32>() {
                icon_index = parsed;
            }
        }
    }
    icon_file.map(|file| (file, icon_index))
}

#[cfg(test)]
pub(super) fn icon_source_path(path: &str) -> String {
    if let Some(local) = extract_shell_appsfolder_local_path(path) {
        return local.to_string();
    }
    if !path.to_ascii_lowercase().ends_with(".lnk") {
        return path.to_string();
    }
    resolve_shortcut_target(path).unwrap_or_else(|| path.to_string())
}

pub(super) fn icon_data_url(dir: &Path, original_path: &str, resolved_source: &str) -> Option<String> {
    #[cfg(windows)]
    {
        let cache_dir = dir.join("launcher-icons");
        fs::create_dir_all(&cache_dir).ok()?;
        let cache_file = cache_dir.join(icon_cache_filename(original_path, resolved_source));
        let bytes = match fs::read(&cache_file) {
            Ok(bytes) => bytes,
            Err(_) => {
                let bytes = extract_icon_png(original_path, resolved_source)?;
                let _ = fs::write(&cache_file, &bytes);
                bytes
            }
        };
        Some(format!("data:image/png;base64,{}", BASE64.encode(bytes)))
    }
    #[cfg(not(windows))]
    {
        let _ = (dir, original_path, resolved_source);
        None
    }
}

pub(super) fn icon_cache_filename(original_path: &str, resolved_source: &str) -> String {
    format!("{}.png", icon_key(original_path, resolved_source))
}

pub(super) fn prune_unused_icons(dir: &Path, active_pairs: &[(String, String)]) -> usize {
    if active_pairs.is_empty() {
        return 0;
    }
    let cache_dir = dir.join("launcher-icons");
    let Ok(entries) = fs::read_dir(&cache_dir) else {
        return 0;
    };
    let active_names: std::collections::HashSet<String> = active_pairs
        .iter()
        .map(|(original, source)| icon_cache_filename(original, source))
        .collect();
    let mut removed = 0;
    for entry in entries.flatten() {
        let path = entry.path();
        let is_png = path
            .extension()
            .and_then(|ext| ext.to_str())
            .is_some_and(|ext| ext.eq_ignore_ascii_case("png"));
        if !is_png {
            continue;
        }
        let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
            continue;
        };
        if !active_names.contains(name) && fs::remove_file(&path).is_ok() {
            removed += 1;
        }
    }
    removed
}

fn icon_key(original_path: &str, resolved_source: &str) -> String {
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for byte in b"icon-v5:"
        .iter()
        .chain(original_path.as_bytes())
        .chain(std::iter::once(&0u8))
        .chain(resolved_source.as_bytes())
    {
        hash ^= u64::from(*byte);
        hash = hash.wrapping_mul(0x0000_0100_0000_01b3);
    }
    for candidate in [original_path, resolved_source] {
        if let Ok(metadata) = fs::metadata(candidate) {
            if let Ok(modified) = metadata.modified() {
                if let Ok(duration) = modified.duration_since(std::time::UNIX_EPOCH) {
                    hash ^= duration.as_secs();
                    hash = hash.wrapping_mul(0x0000_0100_0000_01b3);
                }
            }
        }
    }
    format!("{hash:016x}")
}

pub(super) fn downscale_rgba(width: u32, height: u32, rgba: &[u8], max_dim: u32) -> (u32, u32, Vec<u8>) {
    if width == 0 || height == 0 || (width <= max_dim && height <= max_dim) {
        return (width, height, rgba.to_vec());
    }
    let (dst_w, dst_h) = if width >= height {
        let h = ((u64::from(height) * u64::from(max_dim) + u64::from(width) / 2) / u64::from(width))
            .max(1) as u32;
        (max_dim, h)
    } else {
        let w = ((u64::from(width) * u64::from(max_dim) + u64::from(height) / 2) / u64::from(height))
            .max(1) as u32;
        (w, max_dim)
    };
    let mut out = vec![0u8; (dst_w * dst_h * 4) as usize];
    for dy in 0..dst_h {
        let sy0 = (dy as u64 * height as u64 / dst_h as u64) as u32;
        let sy1 = (((dy + 1) as u64 * height as u64).div_ceil(dst_h as u64) as u32)
            .max(sy0 + 1)
            .min(height);
        for dx in 0..dst_w {
            let sx0 = (dx as u64 * width as u64 / dst_w as u64) as u32;
            let sx1 = (((dx + 1) as u64 * width as u64).div_ceil(dst_w as u64) as u32)
                .max(sx0 + 1)
                .min(width);
            let mut sum_r: u64 = 0;
            let mut sum_g: u64 = 0;
            let mut sum_b: u64 = 0;
            let mut sum_a: u64 = 0;
            let mut count: u64 = 0;
            for sy in sy0..sy1 {
                let row = (sy * width) as usize;
                for sx in sx0..sx1 {
                    let idx = (row + sx as usize) * 4;
                    let a = u64::from(rgba[idx + 3]);
                    sum_r += u64::from(rgba[idx]) * a;
                    sum_g += u64::from(rgba[idx + 1]) * a;
                    sum_b += u64::from(rgba[idx + 2]) * a;
                    sum_a += a;
                    count += 1;
                }
            }
            let out_idx = ((dy * dst_w + dx) * 4) as usize;
            let avg_a = (sum_a + count / 2).checked_div(count).unwrap_or(0);
            if let Some(r) = (sum_r + sum_a / 2).checked_div(sum_a) {
                let g = (sum_g + sum_a / 2).checked_div(sum_a).unwrap_or(0);
                let b = (sum_b + sum_a / 2).checked_div(sum_a).unwrap_or(0);
                out[out_idx] = r.min(255) as u8;
                out[out_idx + 1] = g.min(255) as u8;
                out[out_idx + 2] = b.min(255) as u8;
                out[out_idx + 3] = avg_a.min(255) as u8;
            }
        }
    }
    (dst_w, dst_h, out)
}

#[cfg(windows)]
unsafe fn hbitmap_to_png(
    handle: windows_sys::Win32::Graphics::Gdi::HBITMAP,
) -> Option<Vec<u8>> {
    use windows_sys::Win32::Graphics::Gdi::{
        CreateCompatibleDC, DeleteDC, DeleteObject, GetDIBits, GetObjectW, BITMAP, BITMAPINFO,
        BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS,
    };

    let mut bitmap: BITMAP = std::mem::zeroed();
    if GetObjectW(
        handle,
        std::mem::size_of::<BITMAP>() as i32,
        &mut bitmap as *mut _ as *mut std::ffi::c_void,
    ) == 0
    {
        DeleteObject(handle);
        return None;
    }
    let width = bitmap.bmWidth;
    let height = bitmap.bmHeight;
    if width <= 0 || height <= 0 {
        DeleteObject(handle);
        return None;
    }
    let hdc = CreateCompatibleDC(std::ptr::null_mut());
    if hdc.is_null() {
        DeleteObject(handle);
        return None;
    }
    let result = (|| {
        let mut info: BITMAPINFO = std::mem::zeroed();
        info.bmiHeader = BITMAPINFOHEADER {
            biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
            biWidth: width,
            biHeight: -height,
            biPlanes: 1,
            biBitCount: 32,
            biCompression: BI_RGB,
            biSizeImage: (width * height * 4) as u32,
            biXPelsPerMeter: 0,
            biYPelsPerMeter: 0,
            biClrUsed: 0,
            biClrImportant: 0,
        };
        let mut pixels = vec![0u8; (width * height * 4) as usize];
        if GetDIBits(
            hdc,
            handle,
            0,
            height as u32,
            pixels.as_mut_ptr() as *mut std::ffi::c_void,
            &mut info,
            DIB_RGB_COLORS,
        ) == 0
        {
            return None;
        }
        let mut any_alpha = false;
        let mut any_color = false;
        for pixel in pixels.chunks_exact_mut(4) {
            pixel.swap(0, 2);
            if pixel[3] > 0 {
                any_alpha = true;
            }
            if pixel[0] > 0 || pixel[1] > 0 || pixel[2] > 0 {
                any_color = true;
            }
        }
        if !any_alpha && any_color {
            for pixel in pixels.chunks_exact_mut(4) {
                pixel[3] = 255;
            }
        } else if any_alpha {
            for pixel in pixels.chunks_exact_mut(4) {
                let a = u32::from(pixel[3]);
                if a > 0 && a < 255 {
                    pixel[0] = ((u32::from(pixel[0]) * 255 + a / 2) / a).min(255) as u8;
                    pixel[1] = ((u32::from(pixel[1]) * 255 + a / 2) / a).min(255) as u8;
                    pixel[2] = ((u32::from(pixel[2]) * 255 + a / 2) / a).min(255) as u8;
                }
            }
        }
        encode_png(width as u32, height as u32, &pixels)
    })();
    DeleteDC(hdc);
    DeleteObject(handle);
    result
}

#[cfg(windows)]
fn extract_item_image_png(path: &str) -> Option<Vec<u8>> {
    use std::ffi::c_void;
    use windows_sys::core::GUID;
    use windows_sys::Win32::Foundation::{RPC_E_CHANGED_MODE, SIZE};
    use windows_sys::Win32::Graphics::Gdi::HBITMAP;
    use windows_sys::Win32::System::Com::{
        COINIT_APARTMENTTHREADED, CoInitializeEx, CoUninitialize,
    };
    use windows_sys::Win32::UI::Shell::{
        SHCreateItemFromParsingName, SIIGBF_BIGGERSIZEOK, SIIGBF_ICONONLY, SIIGBF_SCALEUP,
    };

    type Release = unsafe extern "system" fn(*mut c_void) -> u32;
    type GetImage = unsafe extern "system" fn(*mut c_void, SIZE, i32, *mut HBITMAP) -> i32;
    #[repr(C)]
    struct ImageFactoryVtable {
        query_interface: *const c_void,
        add_ref: *const c_void,
        release: Release,
        get_image: GetImage,
    }
    #[repr(C)]
    struct ImageFactoryObject {
        vtable: *const ImageFactoryVtable,
    }
    const IID_IMAGE_FACTORY: GUID = GUID::from_u128(0xbcc18b79_ba16_442f_80c4_8a59c30c463b);

    unsafe {
        let initialized = CoInitializeEx(std::ptr::null(), COINIT_APARTMENTTHREADED as u32);
        if initialized < 0 && initialized != RPC_E_CHANGED_MODE {
            return None;
        }
        let should_uninitialize = initialized >= 0;
        let result = (|| {
            let wide: Vec<u16> = OsStr::new(path)
                .encode_wide()
                .chain(std::iter::once(0))
                .collect();
            let mut factory: *mut c_void = std::ptr::null_mut();
            if SHCreateItemFromParsingName(
                wide.as_ptr(),
                std::ptr::null_mut(),
                &IID_IMAGE_FACTORY,
                &mut factory,
            ) < 0 || factory.is_null()
            {
                return None;
            }
            let object = factory as *mut ImageFactoryObject;
            let mut bitmap: HBITMAP = std::ptr::null_mut();
            let read = ((*(*object).vtable).get_image)(
                factory,
                SIZE { cx: 128, cy: 128 },
                SIIGBF_ICONONLY | SIIGBF_BIGGERSIZEOK | SIIGBF_SCALEUP,
                &mut bitmap,
            );
            let result = if read >= 0 && !bitmap.is_null() {
                hbitmap_to_png(bitmap)
            } else {
                None
            };
            ((*(*object).vtable).release)(factory);
            result
        })();
        if should_uninitialize {
            CoUninitialize();
        }
        result
    }
}

#[cfg(windows)]
fn extract_private_icon_png(path: &str, icon_index: i32) -> Option<Vec<u8>> {
    use windows_sys::Win32::UI::WindowsAndMessaging::{DestroyIcon, PrivateExtractIconsW};

    let wide: Vec<u16> = OsStr::new(path)
        .encode_wide()
        .chain(std::iter::once(0))
        .collect();
    let mut icon = std::ptr::null_mut();
    let mut icon_id = 0u32;
    let count = unsafe {
        PrivateExtractIconsW(wide.as_ptr(), icon_index, 128, 128, &mut icon, &mut icon_id, 1, 0)
    };
    if count == 0 || icon.is_null() {
        return None;
    }
    let png = unsafe { hicon_to_png(icon) };
    unsafe {
        DestroyIcon(icon);
    }
    png
}

#[cfg(windows)]
fn extract_shgetfileinfo_png(path: &str) -> Option<Vec<u8>> {
    use windows_sys::Win32::UI::Shell::{
        SHGetFileInfoW, SHFILEINFOW, SHGFI_ICON, SHGFI_LARGEICON,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::DestroyIcon;

    let wide: Vec<u16> = OsStr::new(path)
        .encode_wide()
        .chain(std::iter::once(0))
        .collect();
    let mut info: SHFILEINFOW = unsafe { std::mem::zeroed() };
    let result = unsafe {
        SHGetFileInfoW(
            wide.as_ptr(),
            0,
            &mut info,
            std::mem::size_of::<SHFILEINFOW>() as u32,
            SHGFI_ICON | SHGFI_LARGEICON,
        )
    };
    if result == 0 || info.hIcon.is_null() {
        return None;
    }
    let png = unsafe { hicon_to_png(info.hIcon) };
    unsafe {
        DestroyIcon(info.hIcon);
    }
    png
}

#[cfg(windows)]
fn extract_single_path_png(path: &str) -> Option<Vec<u8>> {
    let is_shell = path.trim().len() >= 6 && path.trim()[..6].eq_ignore_ascii_case("shell:");
    if !is_shell {
        if let Some(png) = extract_private_icon_png(path, 0) {
            return Some(png);
        }
    }
    if let Some(png) = extract_item_image_png(path) {
        return Some(png);
    }
    if !is_shell {
        return extract_shgetfileinfo_png(path);
    }
    None
}

#[cfg(windows)]
fn extract_icon_png(original_path: &str, resolved_source: &str) -> Option<Vec<u8>> {
    let lower_orig = original_path.to_ascii_lowercase();

    if lower_orig.ends_with(".lnk") {
        if let Some(meta) = resolve_shortcut_metadata(original_path) {
            if let Some(icon_loc) = meta.icon_path {
                let expanded = expand_env_vars(&icon_loc);
                if Path::new(&expanded).exists() {
                    if let Some(png) = extract_private_icon_png(&expanded, meta.icon_index) {
                        return Some(png);
                    }
                    if let Some(png) = extract_item_image_png(&expanded) {
                        return Some(png);
                    }
                }
            }
            if let Some(target) = meta.target {
                if Path::new(&target).exists() {
                    if let Some(png) = extract_single_path_png(&target) {
                        return Some(png);
                    }
                }
            }
        }
        // Fallback to the .lnk file's own shell icon
        if Path::new(original_path).exists() {
            if let Some(png) = extract_item_image_png(original_path) {
                return Some(png);
            }
            if let Some(png) = extract_shgetfileinfo_png(original_path) {
                return Some(png);
            }
        }
        return None;
    }

    if lower_orig.ends_with(".url") {
        if let Some((icon_file, icon_index)) = parse_url_icon(original_path) {
            if Path::new(&icon_file).exists() {
                if let Some(png) = extract_private_icon_png(&icon_file, icon_index) {
                    return Some(png);
                }
            }
        }
        if Path::new(original_path).exists() {
            if let Some(png) = extract_item_image_png(original_path) {
                return Some(png);
            }
            return extract_shgetfileinfo_png(original_path);
        }
        return None;
    }

    if let Some(local) = extract_shell_appsfolder_local_path(original_path) {
        if Path::new(local).exists() {
            if let Some(png) = extract_single_path_png(local) {
                return Some(png);
            }
        }
        let target = normalize_shell_appsfolder_path(original_path);
        return extract_item_image_png(target.as_deref().unwrap_or(original_path));
    }

    if let Some(normalized) = normalize_shell_appsfolder_path(original_path) {
        return extract_item_image_png(&normalized);
    }

    if resolved_source != original_path && Path::new(resolved_source).exists() {
        if let Some(png) = extract_single_path_png(resolved_source) {
            return Some(png);
        }
    }

    extract_single_path_png(original_path)
}

#[cfg(windows)]
unsafe fn hicon_to_png(
    hicon: windows_sys::Win32::UI::WindowsAndMessaging::HICON,
) -> Option<Vec<u8>> {
    use windows_sys::Win32::Graphics::Gdi::{
        CreateCompatibleDC, DeleteDC, DeleteObject, GetDIBits, GetObjectW, BITMAP, BITMAPINFO,
        BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::{GetIconInfo, ICONINFO};

    let mut icon_info: ICONINFO = std::mem::zeroed();
    if GetIconInfo(hicon, &mut icon_info) == 0 {
        return None;
    }
    let color = icon_info.hbmColor;
    let mask = icon_info.hbmMask;
    if color.is_null() {
        if !mask.is_null() {
            DeleteObject(mask);
        }
        return None;
    }

    let mut bitmap: BITMAP = std::mem::zeroed();
    let got = GetObjectW(
        color,
        std::mem::size_of::<BITMAP>() as i32,
        &mut bitmap as *mut _ as *mut std::ffi::c_void,
    );
    if got == 0 {
        DeleteObject(color);
        if !mask.is_null() {
            DeleteObject(mask);
        }
        return None;
    }

    let width = bitmap.bmWidth;
    let height = bitmap.bmHeight;
    if width <= 0 || height <= 0 {
        DeleteObject(color);
        if !mask.is_null() {
            DeleteObject(mask);
        }
        return None;
    }

    let hdc = CreateCompatibleDC(std::ptr::null_mut());
    let result = if hdc.is_null() {
        None
    } else {
        (|| {
            let mut info: BITMAPINFO = std::mem::zeroed();
            info.bmiHeader = BITMAPINFOHEADER {
                biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                biWidth: width,
                biHeight: -height,
                biPlanes: 1,
                biBitCount: 32,
                biCompression: BI_RGB,
                biSizeImage: (width * height * 4) as u32,
                biXPelsPerMeter: 0,
                biYPelsPerMeter: 0,
                biClrUsed: 0,
                biClrImportant: 0,
            };
            let mut pixels = vec![0u8; (width * height * 4) as usize];
            let lines = GetDIBits(
                hdc,
                color,
                0,
                height as u32,
                pixels.as_mut_ptr() as *mut std::ffi::c_void,
                &mut info,
                DIB_RGB_COLORS,
            );
            if lines == 0 {
                return None;
            }

            let stride = ((width + 31) / 32 * 4) as usize;
            let mut mask_pixels = vec![0u8; stride * height as usize];
            let mut has_mask = false;
            if !mask.is_null() {
                let mut mask_info: BITMAPINFO = std::mem::zeroed();
                mask_info.bmiHeader = BITMAPINFOHEADER {
                    biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                    biWidth: width,
                    biHeight: -height,
                    biPlanes: 1,
                    biBitCount: 1,
                    biCompression: BI_RGB,
                    biSizeImage: (stride * height as usize) as u32,
                    biXPelsPerMeter: 0,
                    biYPelsPerMeter: 0,
                    biClrUsed: 0,
                    biClrImportant: 0,
                };
                let mask_lines = GetDIBits(
                    hdc,
                    mask,
                    0,
                    height as u32,
                    mask_pixels.as_mut_ptr() as *mut std::ffi::c_void,
                    &mut mask_info,
                    DIB_RGB_COLORS,
                );
                has_mask = mask_lines > 0;
            }

            let pixel_count = (width * height) as usize;
            let mut rgba = vec![0u8; pixel_count * 4];
            let mut any_alpha = false;
            for index in 0..pixel_count {
                let blue = pixels[index * 4];
                let green = pixels[index * 4 + 1];
                let red = pixels[index * 4 + 2];
                let alpha = pixels[index * 4 + 3];
                rgba[index * 4] = red;
                rgba[index * 4 + 1] = green;
                rgba[index * 4 + 2] = blue;
                rgba[index * 4 + 3] = alpha;
                if alpha > 0 {
                    any_alpha = true;
                }
            }

            if !any_alpha {
                if has_mask {
                    for y in 0..height as usize {
                        for x in 0..width as usize {
                            let byte = mask_pixels[y * stride + x / 8];
                            let bit = (byte >> (7 - (x % 8))) & 1;
                            let index = (y * width as usize + x) * 4;
                            rgba[index + 3] = if bit == 1 { 0 } else { 255 };
                        }
                    }
                } else {
                    for index in 0..pixel_count {
                        rgba[index * 4 + 3] = 255;
                    }
                }
            }

            encode_png(width as u32, height as u32, &rgba)
        })()
    };

    DeleteObject(color);
    if !mask.is_null() {
        DeleteObject(mask);
    }
    if !hdc.is_null() {
        DeleteDC(hdc);
    }
    result
}

fn encode_png(width: u32, height: u32, rgba: &[u8]) -> Option<Vec<u8>> {
    let (out_w, out_h, scaled) = downscale_rgba(width, height, rgba, MAX_ICON_DIM);
    let mut output = Vec::new();
    {
        let mut encoder = png::Encoder::new(&mut output, out_w, out_h);
        encoder.set_color(png::ColorType::Rgba);
        encoder.set_depth(png::BitDepth::Eight);
        let mut writer = encoder.write_header().ok()?;
        writer.write_image_data(&scaled).ok()?;
    }
    Some(output)
}
