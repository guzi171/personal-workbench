use std::fs;
use std::path::Path;

use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};

use super::scan::resolve_shortcut_target;

use super::*;
pub(super) fn icon_source_path(path: &str) -> String {
    if !path.to_ascii_lowercase().ends_with(".lnk") {
        return path.to_string();
    }
    resolve_shortcut_target(path).unwrap_or_else(|| path.to_string())
}

pub(super) fn icon_data_url(dir: &Path, path: &str) -> Option<String> {
    #[cfg(windows)]
    {
        let source_path = icon_source_path(path);
        let cache_dir = dir.join("launcher-icons");
        fs::create_dir_all(&cache_dir).ok()?;
        let cache_file = cache_dir.join(format!("{}.png", icon_key(&source_path)));
        let bytes = match fs::read(&cache_file) {
            Ok(bytes) => bytes,
            Err(_) => {
                let bytes = extract_icon_png(&source_path)?;
                let _ = fs::write(&cache_file, &bytes);
                bytes
            }
        };
        Some(format!("data:image/png;base64,{}", BASE64.encode(bytes)))
    }
    #[cfg(not(windows))]
    {
        let _ = (dir, path);
        None
    }
}

pub(super) fn icon_cache_filename(source_path: &str) -> String {
    format!("{}.png", icon_key(source_path))
}

pub(super) fn prune_unused_icons(dir: &Path, active_sources: &[String]) -> usize {
    if active_sources.is_empty() {
        return 0;
    }
    let cache_dir = dir.join("launcher-icons");
    let Ok(entries) = fs::read_dir(&cache_dir) else {
        return 0;
    };
    let active_names: std::collections::HashSet<String> = active_sources
        .iter()
        .map(|source| icon_cache_filename(source))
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

fn icon_key(path: &str) -> String {
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for byte in b"icon-v4:".iter().chain(path.as_bytes()) {
        hash ^= u64::from(*byte);
        hash = hash.wrapping_mul(0x0000_0100_0000_01b3);
    }
    if let Ok(metadata) = fs::metadata(path) {
        if let Ok(modified) = metadata.modified() {
            if let Ok(duration) = modified.duration_since(std::time::UNIX_EPOCH) {
                hash ^= duration.as_secs();
                hash = hash.wrapping_mul(0x0000_0100_0000_01b3);
            }
        }
    }
    format!("{hash:016x}")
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
        for pixel in pixels.chunks_exact_mut(4) {
            pixel.swap(0, 2);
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
                SIZE { cx: 256, cy: 256 },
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
fn extract_private_icon_png(path: &str) -> Option<Vec<u8>> {
    use windows_sys::Win32::UI::WindowsAndMessaging::{DestroyIcon, PrivateExtractIconsW};

    let wide: Vec<u16> = OsStr::new(path)
        .encode_wide()
        .chain(std::iter::once(0))
        .collect();
    let mut icon = std::ptr::null_mut();
    let mut icon_id = 0u32;
    let count = unsafe {
        PrivateExtractIconsW(wide.as_ptr(), 0, 256, 256, &mut icon, &mut icon_id, 1, 0)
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
fn extract_icon_png(path: &str) -> Option<Vec<u8>> {
    use windows_sys::Win32::UI::Shell::{
        SHGetFileInfoW, SHFILEINFOW, SHGFI_ICON,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::DestroyIcon;

    const SHGFI_JUMBOICON: u32 = 4;

    let wide: Vec<u16> = OsStr::new(path)
        .encode_wide()
        .chain(std::iter::once(0))
        .collect();
    if !path.starts_with("shell:") {
        if let Some(png) = extract_private_icon_png(path) {
            return Some(png);
        }
    }
    if let Some(png) = extract_item_image_png(path) {
        return Some(png);
    }
    let mut info: SHFILEINFOW = unsafe { std::mem::zeroed() };
    let result = unsafe {
        SHGetFileInfoW(
            wide.as_ptr(),
            0,
            &mut info,
            std::mem::size_of::<SHFILEINFOW>() as u32,
            SHGFI_ICON | SHGFI_JUMBOICON,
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
    let mut output = Vec::new();
    {
        let mut encoder = png::Encoder::new(&mut output, width, height);
        encoder.set_color(png::ColorType::Rgba);
        encoder.set_depth(png::BitDepth::Eight);
        let mut writer = encoder.write_header().ok()?;
        writer.write_image_data(rgba).ok()?;
    }
    Some(output)
}

