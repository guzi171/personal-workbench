use std::fs;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tauri::{AppHandle, State};

use crate::model::TimerStatus;
use crate::store::AppStore;

pub const DEFAULT_MANIFEST_URL: &str =
    "https://github.com/guzi171/personal-workbench/releases/latest/download/latest.json";

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReleaseArtifact {
    pub url: String,
    pub sha256: String,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReleaseManifest {
    pub version: String,
    #[serde(default)]
    pub tag: String,
    #[serde(default)]
    pub published_at: String,
    #[serde(default)]
    pub notes: String,
    pub portable: Option<ReleaseArtifact>,
    pub installer: Option<ReleaseArtifact>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateCheckResult {
    pub current_version: String,
    pub latest_version: String,
    pub has_update: bool,
    pub install_mode: String,
    pub notes: String,
    pub published_at: String,
    pub download_url: String,
    pub sha256: String,
}

fn parse_version_tuple(version: &str) -> (u64, u64, u64) {
    let cleaned = version.trim().trim_start_matches('v').trim_start_matches('V');
    let mut parts = cleaned.split('.');
    let major = parts.next().and_then(|s| s.parse::<u64>().ok()).unwrap_or(0);
    let minor = parts.next().and_then(|s| s.parse::<u64>().ok()).unwrap_or(0);
    let patch = parts.next().and_then(|s| s.parse::<u64>().ok()).unwrap_or(0);
    (major, minor, patch)
}

pub fn is_newer_version(current: &str, latest: &str) -> bool {
    parse_version_tuple(latest) > parse_version_tuple(current)
}

fn is_installed_mode(exe_path: &Path) -> bool {
    if let Some(dir) = exe_path.parent() {
        if dir.join("uninstall.exe").exists() {
            return true;
        }
        let lower = dir.to_string_lossy().to_lowercase();
        if lower.contains("\\appdata\\local\\programs\\")
            || lower.contains("\\program files\\")
            || lower.contains("\\program files (x86)\\")
        {
            return true;
        }
    }
    false
}

fn build_http_client() -> Result<reqwest::blocking::Client, String> {
    reqwest::blocking::Client::builder()
        .timeout(Duration::from_secs(60))
        .connect_timeout(Duration::from_secs(15))
        .user_agent(format!("personal-workbench/{}", env!("CARGO_PKG_VERSION")))
        .build()
        .map_err(|error| format!("初始化网络客户端失败：{error}"))
}

fn fetch_manifest(manifest_url: &str) -> Result<ReleaseManifest, String> {
    let client = build_http_client()?;
    let resp = client
        .get(manifest_url)
        .send()
        .map_err(|error| format!("连接更新源失败，请检查网络或代理设置：{error}"))?;
    if !resp.status().is_success() {
        return Err(format!("更新源返回异常状态码：{}", resp.status()));
    }
    resp.json::<ReleaseManifest>()
        .map_err(|error| format!("解析更新清单失败：{error}"))
}

fn download_and_verify(url: &str, expected_sha256: &str, dest: &Path) -> Result<(), String> {
    let client = build_http_client()?;
    let mut resp = client
        .get(url)
        .send()
        .map_err(|error| format!("下载更新包失败：{error}"))?;
    if !resp.status().is_success() {
        return Err(format!("下载更新包返回状态码：{}", resp.status()));
    }

    if let Some(parent) = dest.parent() {
        fs::create_dir_all(parent).map_err(|error| format!("创建临时目录失败：{error}"))?;
    }

    let mut file =
        fs::File::create(dest).map_err(|error| format!("创建更新临时文件失败：{error}"))?;
    let mut hasher = Sha256::new();
    let mut buf = [0u8; 64 * 1024];
    loop {
        let read = resp
            .read(&mut buf)
            .map_err(|error| format!("读取下载流失败：{error}"))?;
        if read == 0 {
            break;
        }
        file.write_all(&buf[..read])
            .map_err(|error| format!("写入更新文件失败：{error}"))?;
        hasher.update(&buf[..read]);
    }
    file.flush()
        .map_err(|error| format!("刷新更新文件失败：{error}"))?;
    drop(file);

    let actual = format!("{:x}", hasher.finalize());
    let expected = expected_sha256.trim().to_lowercase();
    if !expected.is_empty() && actual != expected {
        let _ = fs::remove_file(dest);
        return Err(format!(
            "更新包 SHA256 校验失败（期望 {}，实际 {}），已取消安装。",
            &expected[..expected.len().min(12)],
            &actual[..actual.len().min(12)]
        ));
    }
    Ok(())
}

/// 启动时清理上次便携版更新遗留的 `.old` 文件
pub fn cleanup_old_exe() {
    let Ok(exe) = std::env::current_exe() else {
        return;
    };
    let old_path = old_backup_path(&exe);
    if old_path.exists() {
        let _ = fs::remove_file(&old_path);
    }
}

fn old_backup_path(exe: &Path) -> PathBuf {
    let mut os = exe.as_os_str().to_os_string();
    os.push(".old");
    PathBuf::from(os)
}

#[tauri::command]
pub async fn check_for_updates(manifest_url: Option<String>) -> Result<UpdateCheckResult, String> {
    let url = manifest_url
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| DEFAULT_MANIFEST_URL.to_string());

    tauri::async_runtime::spawn_blocking(move || {
        let manifest = fetch_manifest(&url)?;
        let current = env!("CARGO_PKG_VERSION").to_string();
        let exe = std::env::current_exe()
            .map_err(|error| format!("定位当前程序路径失败：{error}"))?;
        let installed = is_installed_mode(&exe);
        let install_mode = if installed { "installer" } else { "portable" }.to_string();

        let artifact = if installed {
            manifest.installer.clone().or(manifest.portable.clone())
        } else {
            manifest.portable.clone().or(manifest.installer.clone())
        }
        .ok_or_else(|| "更新清单中未找到可用的安装包地址。".to_string())?;

        Ok(UpdateCheckResult {
            has_update: is_newer_version(&current, &manifest.version),
            current_version: current,
            latest_version: manifest.version,
            install_mode,
            notes: manifest.notes,
            published_at: manifest.published_at,
            download_url: artifact.url,
            sha256: artifact.sha256,
        })
    })
    .await
    .map_err(|error| format!("检查更新任务异常：{error}"))?
}

#[tauri::command]
pub async fn install_update(
    app: AppHandle,
    store: State<'_, AppStore>,
    manifest_url: Option<String>,
) -> Result<String, String> {
    if store.view().timer.status != TimerStatus::Idle {
        return Err("当前有未结束的计时，请先结束并保存后再更新。".to_string());
    }

    let url = manifest_url
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| DEFAULT_MANIFEST_URL.to_string());

    let outcome = tauri::async_runtime::spawn_blocking(move || -> Result<String, String> {
        let manifest = fetch_manifest(&url)?;
        let current = env!("CARGO_PKG_VERSION");
        if !is_newer_version(current, &manifest.version) {
            return Ok("当前已是最新版本。".to_string());
        }

        let exe = std::env::current_exe()
            .map_err(|error| format!("定位当前程序路径失败：{error}"))?;
        let installed = is_installed_mode(&exe);

        if installed {
            let artifact = manifest
                .installer
                .ok_or_else(|| "更新清单缺少安装版程序。".to_string())?;
            let temp_installer = std::env::temp_dir()
                .join(format!("personal-workbench-{}-setup.exe", manifest.version));
            download_and_verify(&artifact.url, &artifact.sha256, &temp_installer)?;
            crate::logging::write(
                "INFO",
                "updater.install",
                &format!("mode=installer version={}", manifest.version),
            );
            std::process::Command::new(&temp_installer)
                .spawn()
                .map_err(|error| format!("启动安装程序失败：{error}"))?;
            Ok(format!("已下载 v{} 安装程序，正在退出并启动升级…", manifest.version))
        } else {
            let artifact = manifest
                .portable
                .ok_or_else(|| "更新清单缺少便携版程序。".to_string())?;
            let dir = exe
                .parent()
                .ok_or_else(|| "无法确定程序所在目录。".to_string())?;
            let staged = dir.join(format!(".update-{}.exe", manifest.version));
            download_and_verify(&artifact.url, &artifact.sha256, &staged)?;

            let old_path = old_backup_path(&exe);
            if old_path.exists() {
                let _ = fs::remove_file(&old_path);
            }
            fs::rename(&exe, &old_path)
                .map_err(|error| format!("备份当前程序失败（请检查目录写入权限）：{error}"))?;
            if let Err(error) = fs::rename(&staged, &exe) {
                let _ = fs::rename(&old_path, &exe);
                let _ = fs::remove_file(&staged);
                return Err(format!("替换新版程序失败，已自动回滚：{error}"));
            }

            crate::logging::write(
                "INFO",
                "updater.install",
                &format!("mode=portable version={}", manifest.version),
            );
            std::process::Command::new(&exe)
                .spawn()
                .map_err(|error| format!("拉起新版程序失败：{error}"))?;
            Ok(format!("已更新至 v{}，正在重启…", manifest.version))
        }
    })
    .await
    .map_err(|error| format!("更新任务异常：{error}"))??;

    store.save_for_exit();
    let app_clone = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(350));
        app_clone.exit(0);
    });
    Ok(outcome)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn compares_versions_including_multi_digit_minor() {
        assert!(is_newer_version("1.16.0", "1.17.0"));
        assert!(is_newer_version("1.9.0", "1.10.0"));
        assert!(is_newer_version("1.99.0", "1.100.0"));
        assert!(is_newer_version("1.16.0", "v1.17.0"));
        assert!(!is_newer_version("1.17.0", "1.17.0"));
        assert!(!is_newer_version("1.17.0", "1.16.0"));
    }
}
