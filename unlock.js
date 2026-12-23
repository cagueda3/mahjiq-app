// The only readable code on the published page (same lock as StrikeRX).
// It asks for the passphrase once, unscrambles the app (app.enc) on this device, saves the app's files
// in this device's offline storage, and opens the app. The unscrambling key is remembered on this device,
// so the passphrase is typed once. Without the passphrase, app.enc is unreadable.
(function () {
  var SALT = "7LnkkX+5SrdWmX9UQ6ieFA==";
  var ITERATIONS = 600000;
  var KEY_NAME = "mahjiq-lock-key";
  var BUILD_NAME = "mahjiq-build";
  var APP_CACHE = "mahjiq-app";
  var STAGE_CACHE = "mahjiq-app-next";

  var swReady = ("serviceWorker" in navigator)
    ? navigator.serviceWorker.register("sw.js", { updateViaCache: "none" }).then(function () { return navigator.serviceWorker.ready; })
    : Promise.reject(new Error("no sw"));

  function fromB64(s) { var bin = atob(s), out = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out; }
  function toB64(bytes) { var bin = ""; for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]); return btoa(bin); }
  // Must match normalize() in lock-shared.mjs exactly.
  function normalize(p) { return p.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase(); }

  function deriveKeyBytes(passphrase) {
    var enc = new TextEncoder().encode(normalize(passphrase));
    return crypto.subtle.importKey("raw", enc, "PBKDF2", false, ["deriveBits"]).then(function (base) {
      return crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: fromB64(SALT), iterations: ITERATIONS }, base, 256);
    }).then(function (bits) { return new Uint8Array(bits); });
  }
  function decrypt(keyBytes, sealed) {
    var iv = sealed.slice(0, 12), body = sealed.slice(12);
    return crypto.subtle.importKey("raw", keyBytes, "AES-GCM", false, ["decrypt"]).then(function (key) {
      return crypto.subtle.decrypt({ name: "AES-GCM", iv: iv }, key, body);
    }).then(function (plain) { return new Uint8Array(plain); });
  }

  // Unpack the app's files into offline storage (only when this build is new on this device), then open the app.
  function startGame(plain) {
    showMessage("Opening Mahj IQ...");
    var hlen = new DataView(plain.buffer, plain.byteOffset, 4).getUint32(0);
    var header = JSON.parse(new TextDecoder().decode(plain.subarray(4, 4 + hlen)));
    var base = 4 + hlen, saved = null;
    try { saved = localStorage.getItem(BUILD_NAME); } catch (e) {}
    var gameUrl = new URL("app/index.html", location.href).href;
    return swReady.then(function () { return caches.open(APP_CACHE); }).then(function (cache) {
      return cache.match(gameUrl).then(function (hit) {
        if (hit && saved === header.build) return;
        function put(cache, f) {
          var body = plain.slice(base + f.at, base + f.at + f.len);
          return cache.put(new URL("app/" + f.path, location.href).href, new Response(body, { headers: { "Content-Type": f.type } }));
        }
        function fill(name, files) {
          return caches.delete(name).then(function () { return caches.open(name); }).then(function (c) {
            return Promise.all(files.map(function (f) { return put(c, f); })).then(function () { return c; });
          });
        }
        // Write the new version beside the old one first: if the phone is full, the old app stays and opens.
        return fill(STAGE_CACHE, header.files).then(function () {
          var rest = header.files.filter(function (f) { return f.path !== "index.html"; });
          var front = header.files.filter(function (f) { return f.path === "index.html"; });
          // The front page goes in last, so a half-written app is never treated as ready.
          return caches.delete(STAGE_CACHE)
            .then(function () { return fill(APP_CACHE, rest); })
            .then(function (app) { return Promise.all(front.map(function (f) { return put(app, f); })); })
            .then(function () { try { localStorage.setItem(BUILD_NAME, header.build); } catch (e) {} });
        }, function (err) {
          return caches.delete(STAGE_CACHE).then(function () { if (!hit) throw err; });
        });
      });
    }).then(function () { location.replace(gameUrl); });
  }

  function el(tag, style, text) { var e = document.createElement(tag); if (style) e.setAttribute("style", style); if (text) e.textContent = text; return e; }
  function showMessage(text) {
    var lock = document.getElementById("lock"); lock.textContent = "";
    lock.appendChild(el("p", "color:#1b2a3a;font:18px/1.5 system-ui,-apple-system,sans-serif;max-width:300px;text-align:center;", text));
  }

  function showForm(sealed) {
    var lock = document.getElementById("lock"); lock.textContent = "";
    var img = el("img", "width:112px;height:112px;border-radius:24px;"); img.src = "icon-192-cf4fe471.png"; img.alt = "Mahj IQ";
    var form = el("form", "display:flex;flex-direction:column;align-items:center;gap:14px;width:100%;max-width:320px;");
    var label = el("label", "color:#1b2a3a;font:16px system-ui,-apple-system,sans-serif;", "Enter your passphrase"); label.htmlFor = "pass";
    var input = el("input", "width:100%;box-sizing:border-box;padding:14px;border-radius:12px;border:1px solid #c9c4b6;background:#ffffff;color:#1b2a3a;font:16px system-ui,sans-serif;");
    input.id = "pass"; input.type = "password"; input.autocomplete = "current-password";
    input.setAttribute("autocapitalize", "off"); input.setAttribute("autocorrect", "off"); input.spellcheck = false;
    var showRow = el("label", "color:#4a5868;font:14px system-ui,sans-serif;display:flex;gap:8px;align-items:center;");
    var show = el("input"); show.type = "checkbox"; show.addEventListener("change", function () { input.type = show.checked ? "text" : "password"; });
    showRow.appendChild(show); showRow.appendChild(document.createTextNode("Show what I type"));
    var button = el("button", "width:100%;padding:14px;border:0;border-radius:12px;background:#1f4fd1;color:#ffffff;font:700 16px system-ui,-apple-system,sans-serif;", "Unlock"); button.type = "submit";
    var note = el("p", "min-height:20px;margin:0;color:#b42318;font:14px system-ui,sans-serif;text-align:center;"); note.setAttribute("role", "alert");

    form.addEventListener("submit", function (ev) {
      ev.preventDefault(); if (!input.value.trim()) return;
      button.disabled = true; note.style.color = "#4a5868"; note.textContent = "Checking...";
      var keyBytes;
      deriveKeyBytes(input.value).then(function (k) { keyBytes = k; return decrypt(k, sealed); }).then(function (plain) {
        try { localStorage.setItem(KEY_NAME, toB64(keyBytes)); } catch (e) {}
        return startGame(plain);
      }, function () {
        button.disabled = false; note.style.color = "#b42318"; note.textContent = "That passphrase did not work. Try again."; input.select();
      }).catch(function () { showMessage("Mahj IQ could not open here. Open the page in Safari with your signal on."); });
    });
    form.appendChild(label); form.appendChild(input); form.appendChild(showRow); form.appendChild(button); form.appendChild(note);
    lock.appendChild(img); lock.appendChild(form); input.focus();
  }

  if (!window.crypto || !crypto.subtle || !("serviceWorker" in navigator) || !window.caches) {
    showMessage("This browser cannot open Mahj IQ. Open the page in Safari or Chrome with https."); return;
  }

  // Download the app once: wait until the offline helper has saved it, then read that saved copy.
  // (Without this wait the first visit downloads the 8 MB file twice.)
  showMessage("Loading Mahj IQ... The first time can take a minute.");
  function controlled() {
    if (navigator.serviceWorker.controller) return Promise.resolve();
    return new Promise(function (res) { navigator.serviceWorker.addEventListener("controllerchange", res); setTimeout(res, 4000); });
  }
  swReady.then(controlled, function () {}).then(function () { return fetch("app.enc"); }).then(function (res) { if (!res.ok) throw new Error("load"); return res.arrayBuffer(); }).then(function (buf) {
    var sealed = new Uint8Array(buf), saved = null;
    try { saved = localStorage.getItem(KEY_NAME); } catch (e) {}
    if (!saved) return showForm(sealed);
    return decrypt(fromB64(saved), sealed).then(startGame, function () {
      // The passphrase was changed since this device last unlocked.
      try { localStorage.removeItem(KEY_NAME); } catch (e) {}
      showForm(sealed);
    });
  }).catch(function () { showMessage("Mahj IQ could not load. Check your signal and open it again."); });
})();
