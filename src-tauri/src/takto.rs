//! Hands a plan over to Takto, the office's web tool for site schedules.
//!
//! The requests are made here and not in the window: a page of another origin may not call
//! Takto, and the key stays out of the web view. It lives in the keychain, filed under the
//! address it was entered for, and is never sent anywhere else.
//!
//! Errors are short codes, some with a detail after a colon; src/takto.ts has the words.

use reqwest::{multipart, redirect, Client, Error, RequestBuilder, Response, Url};
use serde::{Deserialize, Serialize};
use std::time::Duration;

#[derive(Serialize)]
pub struct Connection {
    /// The address as it is used from now on, without a path.
    address: String,
    user: String,
    organization: String,
}

#[derive(Deserialize)]
struct Owner {
    user: String,
    organization: String,
}

/// Checks a key and keeps it when Takto accepts it.
#[tauri::command]
pub async fn takto_connect(address: String, key: String) -> Result<Connection, String> {
    let base = origin(&address)?;
    let owner: Owner = answer(
        client()?
            .get(route(&base, "connection"))
            .bearer_auth(key.trim())
            .timeout(Duration::from_secs(20)),
    )
    .await?;
    let address = name(&base);
    keychain::store(&address, key.trim()).map_err(|e| format!("keychain:{e}"))?;
    Ok(Connection { address, user: owner.user, organization: owner.organization })
}

/// Creates a project from a plan. `trades` is a JSON object: task number in the file => trade.
#[tauri::command]
pub async fn takto_send(address: String, name: String, xml: String, trades: String) -> Result<serde_json::Value, String> {
    let base = origin(&address)?;
    let key = keychain::load(&self::name(&base)).ok_or("no_key")?;
    send(&base, &key, name, xml, trades).await
}

/// Removes the key from this computer.
#[tauri::command]
pub fn takto_forget(address: String) -> Result<(), String> {
    keychain::remove(&name(&origin(&address)?)).map_err(|e| format!("keychain:{e}"))
}

async fn send(base: &Url, key: &str, name: String, xml: String, trades: String) -> Result<serde_json::Value, String> {
    let file = multipart::Part::text(xml)
        .file_name("plan.xml")
        .mime_str("application/xml")
        .map_err(|e| e.to_string())?;
    let form = multipart::Form::new().part("file", file).text("name", name).text("trades", trades);
    answer(
        client()?
            .post(route(base, "projects"))
            .bearer_auth(key)
            .multipart(form)
            .timeout(Duration::from_secs(200)),
    )
    .await
}

fn client() -> Result<Client, String> {
    // The provider the updater uses as well; one more would only make the app larger.
    #[allow(deprecated)]
    if rustls::crypto::CryptoProvider::get_default().is_none() {
        let _ = rustls::crypto::ring::default_provider().install_default();
    }
    Client::builder()
        // A redirect would carry the plan to an address nobody entered; it is reported instead.
        .redirect(redirect::Policy::none())
        .connect_timeout(Duration::from_secs(15))
        .user_agent("ProjectPlaner")
        .build()
        .map_err(|e| e.to_string())
}

/// What people paste (without https, or with the page they are on) becomes the address of the server.
fn origin(address: &str) -> Result<Url, String> {
    let text = address.trim();
    let text = if text.contains("://") { text.to_string() } else { format!("https://{text}") };
    let mut url = Url::parse(&text).map_err(|_| "address")?;
    let local = matches!(url.host_str(), Some("localhost" | "127.0.0.1"));
    match url.scheme() {
        "https" => {}
        "http" if local => {}
        "http" => return Err("insecure".into()),
        _ => return Err("address".into()),
    }
    if url.host_str().is_none_or(str::is_empty) {
        return Err("address".into());
    }
    url.set_path("/");
    url.set_query(None);
    url.set_fragment(None);
    let _ = url.set_username("");
    let _ = url.set_password(None);
    Ok(url)
}

fn name(base: &Url) -> String {
    base.as_str().trim_end_matches('/').to_string()
}

fn route(base: &Url, path: &str) -> String {
    format!("{base}api/external/{path}")
}

async fn answer<T: serde::de::DeserializeOwned>(request: RequestBuilder) -> Result<T, String> {
    let response = request.header("Accept", "application/json").send().await.map_err(failure)?;
    let status = response.status();
    if status.is_success() {
        // Another website answers with a page.
        return response.json().await.map_err(|e| if e.is_decode() { "no_takto".into() } else { failure(e) });
    }
    if status.is_redirection() {
        let to = response.headers().get("location").and_then(|v| v.to_str().ok()).unwrap_or_default();
        return Err(format!("redirect:{to}"));
    }
    Err(format!("{}:{}", status.as_u16(), message(response).await))
}

/// The code Takto gives with a refusal, if the answer is one of Takto's.
async fn message(response: Response) -> String {
    #[derive(Deserialize)]
    struct Refusal {
        message: String,
    }
    response.json::<Refusal>().await.map(|r| r.message).unwrap_or_default()
}

/// Whether the request never left (safe to repeat) or its answer got lost (the project may exist).
fn failure(e: Error) -> String {
    if e.is_connect() { "offline" } else { "lost" }.into()
}

#[cfg(target_os = "macos")]
mod keychain {
    use security_framework::passwords::{delete_generic_password, get_generic_password, set_generic_password};

    const SERVICE: &str = "de.wbre.projectplaner.takto";
    /// errSecItemNotFound
    const NOT_FOUND: i32 = -25300;

    pub fn store(address: &str, key: &str) -> Result<(), String> {
        set_generic_password(SERVICE, address, key.as_bytes()).map_err(|e| e.to_string())
    }

    pub fn load(address: &str) -> Option<String> {
        String::from_utf8(get_generic_password(SERVICE, address).ok()?).ok()
    }

    pub fn remove(address: &str) -> Result<(), String> {
        match delete_generic_password(SERVICE, address) {
            Err(e) if e.code() != NOT_FOUND => Err(e.to_string()),
            _ => Ok(()),
        }
    }
}

/// Elsewhere (the app ships for the Mac only) the key lasts until the program ends.
#[cfg(not(target_os = "macos"))]
mod keychain {
    use std::collections::HashMap;
    use std::sync::{LazyLock, Mutex};

    static KEYS: LazyLock<Mutex<HashMap<String, String>>> = LazyLock::new(Default::default);

    pub fn store(address: &str, key: &str) -> Result<(), String> {
        KEYS.lock().unwrap().insert(address.into(), key.into());
        Ok(())
    }

    pub fn load(address: &str) -> Option<String> {
        KEYS.lock().unwrap().get(address).cloned()
    }

    pub fn remove(address: &str) -> Result<(), String> {
        KEYS.lock().unwrap().remove(address);
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    fn run<F: std::future::Future>(f: F) -> F::Output {
        tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap().block_on(f)
    }

    /// Answers one request with fixed text and returns what was asked.
    async fn serve(reply: &'static str) -> (String, tokio::task::JoinHandle<String>) {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = format!("http://{}", listener.local_addr().unwrap());
        let seen = tokio::spawn(async move {
            let (mut stream, _) = listener.accept().await.unwrap();
            let mut data = Vec::new();
            let mut part = [0u8; 4096];
            loop {
                let n = stream.read(&mut part).await.unwrap();
                data.extend_from_slice(&part[..n]);
                let text = String::from_utf8_lossy(&data);
                let Some((head, body)) = text.split_once("\r\n\r\n") else { continue };
                let length = head
                    .lines()
                    .find_map(|l| l.to_ascii_lowercase().strip_prefix("content-length: ").and_then(|v| v.parse::<usize>().ok()))
                    .unwrap_or(0);
                if body.len() >= length || n == 0 {
                    break;
                }
            }
            stream.write_all(reply.as_bytes()).await.unwrap();
            String::from_utf8_lossy(&data).into_owned()
        });
        (address, seen)
    }

    #[test]
    fn addresses() {
        let ok = |s: &str| name(&origin(s).unwrap());
        assert_eq!(ok(" takto.example.com "), "https://takto.example.com");
        assert_eq!(ok("https://takto.example.com/konto?linked=1#x"), "https://takto.example.com");
        assert_eq!(ok("https://me:pw@takto.example.com:8443/"), "https://takto.example.com:8443");
        assert_eq!(ok("http://localhost:8000"), "http://localhost:8000");
        assert_eq!(origin("http://takto.example.com").unwrap_err(), "insecure");
        for bad in ["", "ftp://takto.example.com", "https://", "file:///etc/hosts"] {
            assert_eq!(origin(bad).unwrap_err(), "address", "{bad}");
        }
    }

    #[test]
    fn connects_and_keeps_the_key_for_this_address_only() {
        run(async {
            let (address, seen) = serve("HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: 49\r\nConnection: close\r\n\r\n{\"user\":\"Kim Muster\",\"organization\":\"Bau Eins\"}  ").await;
            let c = takto_connect(format!("{address}/konto"), " takto_abc ".into()).await.unwrap();
            assert_eq!((c.address.as_str(), c.user.as_str(), c.organization.as_str()), (address.as_str(), "Kim Muster", "Bau Eins"));
            let request = seen.await.unwrap();
            assert!(request.starts_with("GET /api/external/connection HTTP/1.1"));
            assert!(request.contains("Bearer takto_abc\r\n"));
            assert_eq!(keychain::load(&address).as_deref(), Some("takto_abc"));
            let other = takto_send("https://other.example.com".into(), "x".into(), "x".into(), "{}".into()).await;
            assert_eq!(other.unwrap_err(), "no_key");
            takto_forget(address.clone()).unwrap();
            assert_eq!(keychain::load(&address), None);
        });
    }

    #[test]
    fn sends_the_plan() {
        run(async {
            let (address, seen) = serve("HTTP/1.1 201 Created\r\nContent-Type: application/json\r\nContent-Length: 22\r\nConnection: close\r\n\r\n{\"project\":{\"id\":\"7\"}}").await;
            let made = send(&origin(&address).unwrap(), "takto_abc", "Kita Süd".into(), "<Project/>".into(), "{\"4\":\"Rohbau\"}".into()).await.unwrap();
            assert_eq!(made["project"]["id"], "7");
            let request = seen.await.unwrap();
            assert!(request.starts_with("POST /api/external/projects HTTP/1.1"));
            for part in ["name=\"file\"; filename=\"plan.xml\"", "<Project/>", "Kita Süd", "{\"4\":\"Rohbau\"}"] {
                assert!(request.contains(part), "{part}");
            }
        });
    }

    /// Hands a plan to a running Takto:
    /// TAKTO_URL=http://127.0.0.1:8000 TAKTO_KEY=takto_… TAKTO_PLAN=plan.xml TAKTO_TRADES=trades.json cargo test
    #[test]
    fn hands_over_to_a_real_takto() {
        let var = |n: &str| std::env::var(n);
        let (Ok(address), Ok(key), Ok(plan), Ok(trades)) = (var("TAKTO_URL"), var("TAKTO_KEY"), var("TAKTO_PLAN"), var("TAKTO_TRADES")) else {
            return;
        };
        let read = |path: String| std::fs::read_to_string(path).unwrap();
        run(async {
            let c = takto_connect(address, key).await.unwrap();
            println!("{} / {}", c.user, c.organization);
            println!("{}", takto_send(c.address, "Übergabe".into(), read(plan), read(trades)).await.unwrap());
        });
    }

    #[test]
    fn says_what_went_wrong() {
        run(async {
            for (reply, code) in [
                ("HTTP/1.1 401 Unauthorized\r\nContent-Type: application/json\r\nContent-Length: 27\r\nConnection: close\r\n\r\n{\"message\":\"invalid_token\"}", "401:invalid_token"),
                ("HTTP/1.1 502 Bad Gateway\r\nContent-Length: 4\r\nConnection: close\r\n\r\noops", "502:"),
                ("HTTP/1.1 301 Moved\r\nLocation: https://www.example.com/\r\nContent-Length: 0\r\nConnection: close\r\n\r\n", "redirect:https://www.example.com/"),
                ("HTTP/1.1 200 OK\r\nContent-Type: text/html\r\nContent-Length: 6\r\nConnection: close\r\n\r\n<html>", "no_takto"),
                ("", "lost"),
            ] {
                let (address, seen) = serve(reply).await;
                let error = takto_connect(address.clone(), "takto_abc".into()).await.err().unwrap();
                assert_eq!(error, code);
                assert_eq!(keychain::load(&address), None);
                seen.await.unwrap();
            }
            // Nobody listens there.
            assert_eq!(takto_connect("http://127.0.0.1:9".into(), "x".into()).await.err().unwrap(), "offline");
        });
    }
}
