use super::*;

pub(super) fn one<'a>(headers: &'a HeaderMap, name: &str) -> Option<&'a str> {
    let mut fields = headers.get_all(name).iter();
    let value = fields.next()?.to_str().ok()?;
    fields.next().is_none().then_some(value)
}

pub(super) fn validate(request: &Incoming) -> Result<(), Failure> {
    let uri = request.uri();
    let headers = request.headers();
    let host = "www.sonexo.app";
    if !matches!(
        (uri.scheme_str(), uri.authority().map(|a| a.as_str())),
        (Some("https"), Some("www.sonexo.app")) | (None, None)
    ) || ((uri.authority().is_none() || headers.contains_key("host"))
        && one(headers, "host") != Some(host))
        || uri.query().is_some_and(|q| {
            q.len() > 4096 || uri.path() != "/api/desktop/authorize" || request.method() != "GET"
        })
        || request.body().len() > 4096
        || (request.method() == "GET" && !request.body().is_empty())
    {
        return Err(Failure::Invalid);
    }
    Ok(())
}

pub(super) fn form<T: serde::de::DeserializeOwned>(request: &Incoming) -> Result<T, Failure> {
    let mime = one(request.headers(), "content-type")
        .and_then(|h| h.split(';').next())
        .ok_or(Failure::Invalid)?;
    if !mime
        .trim()
        .eq_ignore_ascii_case("application/x-www-form-urlencoded")
    {
        return Err(Failure::Invalid);
    }
    serde_urlencoded::from_bytes(request.body()).map_err(|_| Failure::Invalid)
}

pub(super) fn bearer(headers: &HeaderMap) -> Result<Key, Failure> {
    let token = one(headers, "authorization")
        .and_then(|v| v.strip_prefix("Bearer "))
        .filter(|v| opaque(v))
        .ok_or(Failure::InvalidToken)?;
    Ok(fingerprint(token))
}

pub(super) fn json(value: Value) -> Outgoing {
    Response::builder()
        .header("content-type", "application/json")
        .body(value.to_string().into_bytes())
        .unwrap()
}

pub(super) fn finish(result: Outcome) -> Outgoing {
    let mut out = result.unwrap_or_else(|e| {
        let (code, reason) = match e {
            Failure::Invalid => (StatusCode::BAD_REQUEST, "invalid_request"),
            Failure::Forbidden => (StatusCode::FORBIDDEN, "access_denied"),
            Failure::InvalidGrant => (StatusCode::BAD_REQUEST, "invalid_grant"),
            Failure::InvalidToken => (StatusCode::UNAUTHORIZED, "invalid_token"),
            Failure::Unavailable => (StatusCode::SERVICE_UNAVAILABLE, "temporarily_unavailable"),
        };
        let mut response = json(json!({"error":reason}));
        *response.status_mut() = code;
        if code == StatusCode::UNAUTHORIZED {
            response
                .headers_mut()
                .insert("www-authenticate", "Bearer".parse().unwrap());
        }
        response
    });
    let h = out.headers_mut();
    for (name, value) in [
        ("cache-control", "private, no-store"),
        ("pragma", "no-cache"),
        ("x-frame-options", "DENY"),
        ("x-content-type-options", "nosniff"),
        ("referrer-policy", "no-referrer"),
    ] {
        h.insert(name, http::HeaderValue::from_static(value));
    }
    out
}

// The only substitutions in these pages are generated base64url values and
// the canonical, prevalidated loopback URL. No account names or private URLs.
fn html(code: StatusCode, content: &str, target: &str) -> Outgoing {
    let body = format!(
        r#"<!doctype html><html lang="es"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Sonexo · Vincular equipo</title>
<style>
body{{color-scheme:dark;background:#0b0c19;color:#f4f5fb;font:1rem/1.55 system-ui,sans-serif;margin:0}}
main{{max-width:28rem;margin:8vh auto;padding:2rem;border-radius:1.5rem;background:#1b1b28}}
strong,a{{color:#52e1d4}} h1{{line-height:1.2}} small{{color:#bfc0cf}}
button{{border:0;background:#373844;border-radius:2rem;padding:.7rem 1.2rem;margin:.4rem .4rem 0 0;font:inherit;cursor:pointer}}
button[value=allow]{{background:#52e1d4;color:#0b0c19;font-weight:700}}
</style><main><strong>Sonexo</strong> · Escritorio{content}</main></html>"#
    );
    // Some browsers apply form-action to the subsequent 303 as well.
    Response::builder().status(code).header("content-type","text/html; charset=utf-8")
        .header("content-security-policy",format!("default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'self' {target}"))
        .body(body.into_bytes()).unwrap()
}

pub(super) fn sign_in(unlinked: bool) -> Outgoing {
    let (status, title, hint) = if unlinked {
        (
            StatusCode::FORBIDDEN,
            "Tu cuenta no está vinculada con Google",
            "En Mi perfil, vincula tu cuenta de Google.",
        )
    } else {
        (
            StatusCode::UNAUTHORIZED,
            "Entra con Google",
            "En el menú de Sonexo, abre Mi perfil y elige Continuar con Google.",
        )
    };
    html(
        status,
        &format!(
            r#"<h1>{title}</h1><p>{hint} Luego vuelve aquí y recarga esta página.</p>
<a href="/" target="_blank" rel="noopener noreferrer">Abrir Sonexo en otra pestaña</a>"#
        ),
        "",
    )
}

pub(super) fn consent(csrf: &str, account: &str, redirect: &str) -> Outgoing {
    html(
        StatusCode::OK,
        &format!(
            r#"<h1>¿Vincular este equipo?</h1>
<small>Cuenta de Sonexo vinculada con Google · {}</small>
<p>Durante 15 minutos, Sonexo Native podrá leer tus canciones, Me gusta, álbumes guardados, listas y recuentos de escuchas y búsquedas.</p>
<p>Solo permite la conexión si la iniciaste en la app de este equipo. Las canciones que importes seguirán guardadas aquí al vencer el permiso.</p>
<form method="post" action="/api/desktop/authorize">
<input type="hidden" name="csrf" value="{csrf}">
<button name="decision" value="allow">Permitir lectura</button>
<button name="decision" value="deny">Cancelar</button></form>"#,
            &account[..8]
        ),
        redirect,
    )
}
