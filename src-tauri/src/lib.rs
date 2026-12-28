use std::path::{Path, PathBuf};
use std::process::Command;
use tauri::Manager;

mod takto;

/// The Java program of a runtime folder, if that runtime is there.
fn java_in(runtime: &Path) -> Option<PathBuf> {
    let java = runtime
        .join("bin")
        .join(if cfg!(windows) { "java.exe" } else { "java" });
    java.is_file().then_some(java)
}

/// Reads a Microsoft Project file (.mpp, .mpt) and returns it as MS Project XML.
///
/// The work is done by MPXJ, a Java library packed into the app together with a
/// small Java runtime per processor type (see scripts/build-mpp-converter.sh).
#[tauri::command]
async fn convert_mpp(app: tauri::AppHandle, path: String) -> Result<String, String> {
    let dir = app
        .path()
        .resource_dir()
        .map_err(|e| e.to_string())?
        .join("mpp");
    tauri::async_runtime::spawn_blocking(move || convert(&dir, Path::new(&path)))
        .await
        .map_err(|e| e.to_string())?
}

fn convert(dir: &Path, input: &Path) -> Result<String, String> {
    let lib = dir.join("lib");
    let java = java_in(&dir.join(format!("jre-{}", std::env::consts::ARCH)));
    let (Some(java), true) = (java, lib.is_dir()) else {
        return Err("Diese Version von ProjectPlaner enthält den mpp-Konverter nicht.".into());
    };

    // Files copied into the app can lose their "executable" mark.
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let helper = java.parent().unwrap().parent().unwrap().join("lib").join("jspawnhelper");
        for file in [&java, &helper] {
            if let Ok(meta) = std::fs::metadata(file) {
                let mut perm = meta.permissions();
                if perm.mode() & 0o111 == 0 {
                    perm.set_mode(0o755);
                    let _ = std::fs::set_permissions(file, perm);
                }
            }
        }
    }

    let output = std::env::temp_dir().join(format!("projectplaner-{}.xml", std::process::id()));
    // Java cannot open every file name (an umlaut written as "u" plus two dots, as macOS does it,
    // is lost when the program has no language set). The converter gets a copy with a plain name.
    let plain = input.to_str().is_some_and(|s| s.is_ascii());
    let copy = std::env::temp_dir().join(format!(
        "projectplaner-{}.{}",
        std::process::id(),
        input.extension().and_then(|e| e.to_str()).filter(|e| e.is_ascii()).unwrap_or("mpp")
    ));
    if !plain {
        std::fs::copy(input, &copy).map_err(|e| format!("Die Datei konnte nicht gelesen werden ({e})."))?;
    }
    let source = if plain { input } else { copy.as_path() };
    let classpath = lib.join("*").into_os_string();
    let mut command = Command::new(&java);
    command
        .arg("-Xmx1g")
        .arg("-Djava.awt.headless=true")
        .arg("-cp")
        .arg(&classpath)
        .arg("org.mpxj.sample.MpxjConvert")
        .arg(source)
        .arg(&output);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0000); // no console window
    }
    let result = command.output();
    if !plain {
        let _ = std::fs::remove_file(&copy);
    }
    let result = result.map_err(|e| format!("Der mpp-Konverter ließ sich nicht starten: {e}"))?;
    let xml = std::fs::read_to_string(&output);
    let _ = std::fs::remove_file(&output);

    if !result.status.success() {
        let text = format!(
            "{}{}",
            String::from_utf8_lossy(&result.stdout),
            String::from_utf8_lossy(&result.stderr)
        );
        if text.contains("password protected") {
            return Err("Die Datei ist kennwortgeschützt. Bitte in MS Project ohne Kennwort speichern.".into());
        }
        // MPXJ reports the cause in a line like "Conversion Error: ...Exception: reason".
        let reason = text
            .lines()
            .find(|l| l.contains("Conversion Error") || l.contains("Exception"))
            .unwrap_or("unbekannter Fehler")
            .trim()
            .to_string();
        return Err(format!("Die Datei konnte nicht gelesen werden ({reason})."));
    }
    xml.map_err(|e| format!("Das Ergebnis des mpp-Konverters fehlt: {e}"))
}

/// Whether this build knows an update address (release builds do, test builds do not).
#[tauri::command]
fn has_updater(app: tauri::AppHandle) -> bool {
    app.config().plugins.0.contains_key("updater")
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_process::init())
        .invoke_handler(tauri::generate_handler![
            convert_mpp,
            has_updater,
            takto::takto_connect,
            takto::takto_send,
            takto::takto_forget
        ])
        .setup(|app| {
            // The update address and its public key are added at release time. A build
            // without them (local or test build) simply has no updater.
            if app.config().plugins.0.contains_key("updater") {
                app.handle()
                    .plugin(tauri_plugin_updater::Builder::new().build())?;
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running ProjectPlaner");
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Runs the real converter when it has been built and a sample file is given:
    /// MPP_SAMPLE=/path/to/file.mpp cargo test
    #[test]
    fn converts_a_sample_file() {
        let Ok(sample) = std::env::var("MPP_SAMPLE") else { return };
        let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("resources").join("mpp");
        let xml = convert(&dir, Path::new(&sample)).expect("conversion");
        assert!(xml.contains("<Project"));
        assert!(xml.contains("<Task>"));
    }

    #[test]
    fn reports_a_missing_converter() {
        let err = convert(Path::new("/nonexistent"), Path::new("x.mpp")).unwrap_err();
        assert!(err.contains("mpp-Konverter"));
    }
}
