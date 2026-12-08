/*
 * Triaina CMS — script de l'aperçu visuel.
 *
 * Injecté par le CMS dans les pages du site affichées dans l'éditeur (document isolé,
 * origine opaque). Il décrit la page à l'éditeur, applique les modifications pendant la
 * frappe et signale les clics sur les zones modifiables. Il ne fait rien ailleurs.
 */
(function () {
  "use strict";
  var config = window.__TRIAINA_PREVIEW__;
  if (!config || window.parent === window) return;

  var CHANNEL = "triaina-preview";
  var SKIP = { SCRIPT: 1, STYLE: 1, NOSCRIPT: 1, TEMPLATE: 1, IFRAME: 1, OBJECT: 1 };
  var MAX_KEY = 3000;

  var els = [];
  var indexOf = new Map();
  var bindings = {};
  var byElement = new Map();
  var originals = new Map();
  // Copies créées par les carrousels (swiper-slide-duplicate, slick-cloned…) → élément d'origine.
  var twinOf = new Map();
  var twinsOf = new Map();
  var hovered = null;
  var selected = null;
  // Modification directe d'un texte (double-clic) : { el, id, mode }.
  var editing = null;
  var editHint = "";

  function post(message) {
    message.channel = CHANNEL;
    window.parent.postMessage(message, config.origin);
  }

  // Requêtes des scripts du site (fetch, XHR : index de recherche, contenus chargés à la demande) : une adresse racine
  // (« /_da/index-fr.json ») ou du site lui-même passe par l'aperçu, comme les attributs réécrits par le serveur.
  // La CSP de l'aperçu n'autorise que ce préfixe.
  var siteOrigins = (config.origins || []).concat(location.protocol + "//" + location.host);
  function toPreview(url) {
    if (typeof url !== "string") return url;
    for (var i = 0; i < siteOrigins.length; i++) {
      var origin = siteOrigins[i];
      if (url === origin || url.indexOf(origin + "/") === 0 || url.indexOf(origin + "?") === 0) {
        url = url.slice(origin.length);
        if (url.charAt(0) !== "/") url = "/" + url;
        break;
      }
    }
    if (url.charAt(0) !== "/" || url.charAt(1) === "/" || url === config.prefix || url.indexOf(config.prefix + "/") === 0) return url;
    return config.prefix + url;
  }
  // Formulaires du site (recherche…) : l'aperçu, isolé, n'a pas le droit d'en envoyer, et le navigateur n'émet alors
  // même pas l'événement « submit ». On l'émet nous-mêmes : les scripts du site le traitent (ex. ouvrir le premier
  // résultat, qui passe par followLink), sans navigation ni envoi réel.
  function submitForm(form) {
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  }
  var nativeFetch = window.fetch;
  if (nativeFetch) {
    window.fetch = function (input, init) {
      return nativeFetch.call(window, typeof input === "string" ? toPreview(input) : input instanceof URL ? toPreview(input.href) : input, init);
    };
  }
  if (window.XMLHttpRequest) {
    var nativeOpen = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function (method, url) {
      var args = Array.prototype.slice.call(arguments);
      args[1] = url instanceof URL ? toPreview(url.href) : toPreview(url);
      return nativeOpen.apply(this, args);
    };
  }

  // ⌘/Ctrl + « + », « − », « 0 » : même lecture que zoomShortcut (src/features/editor/visual/zoom.ts).
  function zoomShortcut(event) {
    if (!(event.metaKey || event.ctrlKey) || event.altKey) return null;
    var key = event.key;
    var code = event.code;
    if (key === "+" || key === "=" || code === "NumpadAdd") return "in";
    if (key === "-" || key === "_" || code === "NumpadSubtract") return "out";
    if (key === "0" || code === "Digit0" || code === "Numpad0") return "fit";
    return null;
  }

  // ——— Description de la page ———

  function addUrls(list, value) {
    if (!value) return;
    value.split(",").forEach(function (part) {
      var url = part.trim().split(/\s+/)[0];
      if (url && url.indexOf("data:") !== 0 && list.indexOf(url) === -1) list.push(url);
    });
  }

  function imagesOf(el) {
    var list = [];
    var tag = el.tagName;
    if (tag === "IMG" || tag === "SOURCE") {
      if (tag === "IMG") addUrls(list, el.getAttribute("src"));
      var srcset = el.getAttribute("srcset");
      if (srcset) addUrls(list, srcset);
      addUrls(list, el.getAttribute("data-src"));
    }
    if (tag === "VIDEO") addUrls(list, el.getAttribute("poster"));
    var style = el.getAttribute("style");
    if (style && style.indexOf("url(") !== -1) {
      style.replace(/url\(\s*["']?([^"')]+)["']?\s*\)/g, function (_, url) {
        addUrls(list, url);
        return "";
      });
    }
    ["data-bg", "data-background", "data-background-image"].forEach(function (name) {
      addUrls(list, el.getAttribute(name));
    });
    return list;
  }

  function scan() {
    els = [];
    indexOf = new Map();
    var nodes = [];

    // Renvoie le texte de l'élément sans espaces (hors scripts), en décrivant ses descendants.
    // `offIn` : position libre de l'élément ou de son plus proche ancêtre (data-triaina-offset).
    function walk(el, underText, parent, offIn, styIn) {
      var i = els.length;
      els.push(el);
      indexOf.set(el, i);
      var node = { i: i, end: i, tag: el.tagName.toLowerCase() };
      if (parent) node.parent = parent;
      nodes.push(node);
      // Texte direct (hors éléments enfants), calculé avant de parcourir les enfants.
      var direct = false;
      for (var t = el.firstChild; t && !direct; t = t.nextSibling) if (t.nodeType === 3 && /\S/.test(t.nodeValue)) direct = true;
      var offset = el.getAttribute("data-triaina-offset");
      var inherited = offset || offIn;
      var styleHere = el.getAttribute("data-triaina-style");
      var styleInherited = styleHere || styIn;
      var key = "";
      for (var child = el.firstChild; child; child = child.nextSibling) {
        if (child.nodeType === 3) {
          key += child.nodeValue.replace(/\s+/g, "");
        } else if (child.nodeType === 1 && !SKIP[child.tagName] && child.id !== "__triaina_preview") {
          key += walk(child, underText || direct, node, inherited, styleInherited);
        }
      }
      node.end = els.length - 1;
      if (key && key.length <= MAX_KEY) node.key = key.normalize("NFC");
      if (direct && !underText) node.block = true;
      var imgs = imagesOf(el);
      if (imgs.length) node.imgs = imgs;
      var placeholder = el.getAttribute("placeholder");
      if (placeholder && placeholder.trim()) node.ph = placeholder.replace(/\s+/g, "").normalize("NFC");
      var marker = el.getAttribute("data-triaina");
      if (marker) node.marker = marker;
      if (offset) node.off = offset;
      if (inherited) node.offIn = inherited;
      if (styleHere) node.sty = styleHere;
      if (styleInherited) node.styIn = styleInherited;
      return key;
    }

    if (document.body) walk(document.body, false, null, null, null);
    // Bloc parent (début et fin) : borne les textes vides en début ou fin de section.
    nodes.forEach(function (n) {
      if (n.parent) {
        n.ps = n.parent.i;
        n.pe = n.parent.end;
      }
      delete n.parent;
    });
    post({
      type: "outline",
      title: document.title,
      status: config.status,
      unreachable: config.unreachable,
      // Un élément stylé (data-triaina-style) est toujours décrit, même sans texte court : une grande section
      // (carrousel, grille de tuiles) garde ainsi son style réglable.
      nodes: nodes.filter(function (n) {
        return n.key || n.imgs || n.marker || n.block || n.ph || n.off || n.sty;
      }),
    });
  }

  // ——— Application des valeurs ———

  var decoder = document.createElement("div");

  // Remplace le texte en gardant la structure (icônes, spans décoratifs) s'il n'y a qu'un nœud texte.
  function setText(el, value) {
    var walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    var texts = [];
    for (var n = walker.nextNode(); n; n = walker.nextNode()) if (/\S/.test(n.nodeValue)) texts.push(n);
    if (texts.length === 1) {
      var match = /^(\s*)[\s\S]*?(\s*)$/.exec(texts[0].nodeValue);
      texts[0].nodeValue = match[1] + value + match[2];
    } else el.textContent = value;
  }

  function apply(binding, value) {
    applyTo(binding, binding.el, value);
    (twinsOf.get(binding.el) || []).forEach(function (twin) {
      applyTo(binding, twin, value);
    });
    if (binding.el === selected || binding.el === hovered) requestAnimationFrame(place);
  }

  function applyTo(binding, el, value) {
    if (binding.mode === "html" || binding.mode === "text") {
      if (!originals.has(el)) originals.set(el, el.innerHTML);
      if (value === null || value === undefined || value === "") {
        if (el.innerHTML !== originals.get(el)) el.innerHTML = originals.get(el);
      } else if (binding.mode === "text") setText(el, value);
      else {
        decoder.innerHTML = value;
        var only = decoder.childNodes.length === 1 ? decoder.firstElementChild : null;
        // Un seul paragraphe saisi dans un élément déjà paragraphe : on ne l'imbrique pas.
        var html = only && only.tagName === el.tagName ? only.innerHTML : value;
        decoder.innerHTML = html;
        if (!decoder.firstElementChild) setText(el, decoder.textContent);
        else if (el.innerHTML !== html) el.innerHTML = html;
      }
    } else if (binding.mode === "src") {
      if (!value) return;
      var tag = el.tagName;
      if ((tag === "IMG" || tag === "SOURCE") && el.getAttribute("src") === value) return;
      if (tag === "IMG") {
        el.removeAttribute("srcset");
        el.removeAttribute("sizes");
        if (el.getAttribute("src") !== value) el.setAttribute("src", value);
        var picture = el.parentElement;
        if (picture && picture.tagName === "PICTURE") {
          Array.prototype.forEach.call(picture.querySelectorAll("source"), function (source) {
            source.setAttribute("srcset", value);
          });
        }
      } else if (tag === "VIDEO") el.setAttribute("poster", value);
      else if (tag === "SOURCE") el.setAttribute("srcset", value);
      else el.style.backgroundImage = 'url("' + value.replace(/"/g, '\\"') + '")';
    } else if (binding.mode === "attr" && binding.attr) {
      el.setAttribute(binding.attr, value || "");
    }
  }

  function signature(el) {
    return el.tagName + "|" + el.className + "|" + (el.textContent || "").replace(/\s+/g, "").slice(0, 200) + "|" + (el.getAttribute("src") || "");
  }

  function findTwins() {
    twinOf = new Map();
    twinsOf = new Map();
    var bySignature = new Map();
    byElement.forEach(function (_, el) {
      var sig = signature(el);
      if (!bySignature.has(sig)) bySignature.set(sig, el);
    });
    var clones = document.querySelectorAll("[class*='duplicate'],[class*='clone']");
    Array.prototype.forEach.call(clones, function (clone) {
      [clone].concat(Array.prototype.slice.call(clone.querySelectorAll("*"))).forEach(function (el) {
        if (byElement.has(el) || twinOf.has(el)) return;
        var original = bySignature.get(signature(el));
        if (!original || original === el) return;
        twinOf.set(el, original);
        twinsOf.set(original, (twinsOf.get(original) || []).concat(el));
        el.setAttribute("data-triaina-edit", "");
      });
    });
  }

  // ——— Surlignage (dans une ombre DOM : aucun conflit avec les styles du site) ———

  var host = document.createElement("div");
  host.id = "__triaina_preview";
  host.style.cssText = "position:fixed;inset:0;pointer-events:none;z-index:2147483647;";
  var shadow = host.attachShadow({ mode: "open" });
  shadow.innerHTML =
    "<style>" +
    ".box{position:fixed;display:none;border-radius:4px;box-sizing:border-box;transition:all .12s ease-out}" +
    ".hover{border:2px solid #2563eb;background:rgba(37,99,235,.06)}" +
    ".selected{border:2px solid #2563eb;background:rgba(37,99,235,.1);box-shadow:0 0 0 4px rgba(37,99,235,.18)}" +
    ".label{position:absolute;left:-2px;bottom:100%;margin-bottom:4px;max-width:320px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" +
    "background:#2563eb;color:#fff;font:600 11px/1.6 system-ui,-apple-system,sans-serif;padding:1px 7px;border-radius:4px}" +
    ".below .label{bottom:auto;top:100%;margin:4px 0 0}" +
    ".tools{position:fixed;display:none;gap:2px;padding:2px;border-radius:7px;background:#0f172a;box-shadow:0 4px 14px rgba(15,23,42,.3);pointer-events:auto}" +
    ".tools button{all:unset;cursor:pointer;color:#fff;font:600 13px/1 system-ui,-apple-system,sans-serif;width:26px;height:24px;display:grid;place-items:center;border-radius:5px}" +
    ".tools button:hover,.tools button:focus-visible{background:#2563eb}" +
    ".tools [data-act=drag]{cursor:grab}" +
    ".drop{position:fixed;display:none;background:#2563eb;border-radius:2px;box-shadow:0 0 0 2px rgba(255,255,255,.8)}" +
    ".ghost{position:fixed;display:none;max-width:220px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;padding:4px 10px;border-radius:6px;background:#2563eb;color:#fff;font:600 12px/1.5 system-ui,-apple-system,sans-serif;box-shadow:0 6px 18px rgba(15,23,42,.3)}" +
    "[data-triaina-item]{cursor:grab}" +
    ".guide{position:fixed;display:none;background:#ec4899;pointer-events:none;z-index:1}" +
    ".guide.v{width:1px}.guide.h{height:1px}" +
    ".resize{position:fixed;display:none;width:12px;height:12px;margin:-6px 0 0 -6px;border-radius:3px;background:#fff;border:2px solid #2563eb;box-shadow:0 1px 4px rgba(15,23,42,.35);cursor:nwse-resize;pointer-events:auto;touch-action:none}" +
    // Poignées de la largeur (bord droit) et de la hauteur (bord bas) du cadre : barrettes, au milieu du bord.
    ".grip{position:fixed;display:none;border-radius:4px;background:#fff;border:2px solid #2563eb;box-shadow:0 1px 4px rgba(15,23,42,.35);pointer-events:auto;touch-action:none;box-sizing:border-box}" +
    ".grip.gx{width:10px;height:26px;margin:-13px 0 0 -5px;cursor:ew-resize}.grip.gy{width:26px;height:10px;margin:-5px 0 0 -13px;cursor:ns-resize}" +
    // Sélection multiple (⌘/Ctrl ou ⇧ + clic) : un cadre numéroté par élément.
    ".multi .n{position:absolute;top:-11px;left:-11px;min-width:18px;height:18px;padding:0 4px;box-sizing:border-box;border-radius:9px;background:#2563eb;color:#fff;font:700 11px/18px system-ui,-apple-system,sans-serif;text-align:center;box-shadow:0 0 0 2px #fff}" +
    ".size{position:fixed;display:none;padding:2px 7px;border-radius:4px;background:#0f172a;color:#fff;font:600 11px/1.6 system-ui,-apple-system,sans-serif;pointer-events:none}" +
    // Sélection lisible sur fond sombre comme sur fond clair (liseré blanc autour du bleu).
    ".selected{outline:1px solid rgba(255,255,255,.9);outline-offset:0}" +
    // « Ouvrir la page » : suivre le lien (bouton, carte, lien) de l'élément sélectionné.
    ".follow{all:unset;position:fixed;display:none;cursor:pointer;pointer-events:auto;padding:4px 9px;border-radius:6px;background:#0f172a;color:#fff;font:600 11px/1.5 system-ui,-apple-system,sans-serif;white-space:nowrap;box-shadow:0 4px 14px rgba(15,23,42,.3)}" +
    ".follow:hover,.follow:focus-visible{background:#2563eb}" +
    "</style>" +
    '<div class="box selected"></div><div class="box hover"><span class="label"></span></div><div class="resize" title="Glisser pour changer la taille"></div><div class="grip gx" title="Glisser pour changer la largeur"></div><div class="grip gy" title="Glisser pour changer la hauteur"></div><div class="size"></div><button type="button" class="follow" title="Ouvrir la page de ce lien dans l\u2019éditeur (ou ⌘ + clic sur le lien)">Ouvrir la page ↗</button>';
  var hoverBox = shadow.querySelector(".hover");
  var hoverLabel = shadow.querySelector(".label");
  var selectedBox = shadow.querySelector(".selected");
  var followButton = shadow.querySelector(".follow");

  // Lien interne porté par la sélection : l'élément est (ou est dans) un lien, ou il en contient un (carte, tuile).
  function linkOf(el) {
    if (!el || !el.closest) return null;
    var link = el.closest("a[href]") || (el.querySelector && el.querySelector("a[href]"));
    if (!link) return null;
    var href = link.getAttribute("href") || "";
    if (!href || href.charAt(0) === "#" || /^(mailto|tel|javascript):/i.test(href)) return null;
    return link;
  }
  // Demande à l'éditeur d'ouvrir la page du lien (l'aperçu, lui, ne navigue jamais seul). direct : l'éditeur l'ouvre
  // tout de suite (pastille « Ouvrir la page », ⌘/Ctrl + clic) ; sinon il propose de l'ouvrir.
  function followLink(link, direct) {
    var url;
    try {
      url = new URL(link.href, document.baseURI);
    } catch {
      return;
    }
    // Page du site : adresse de l'aperçu, adresse racine ajoutée par un script (résultats de recherche : « /la-cave »,
    // hors du préfixe) ou adresse complète du site.
    var prefixed = url.pathname === config.prefix || url.pathname.indexOf(config.prefix + "/") === 0;
    var path = null;
    if (url.host === location.host) path = prefixed ? url.pathname.slice(config.prefix.length) || "/" : url.pathname;
    else if ((config.origins || []).indexOf(url.origin) !== -1) path = url.pathname;
    // Résultat d'une recherche ou d'une liste de suggestions : la page s'ouvre directement (c'est le but du clic).
    var picked = link.closest && link.closest("[role=search],[role=listbox],[aria-live]");
    post({ type: "navigate", path: path, label: (link.textContent || "").replace(/\s+/g, " ").trim().slice(0, 80), direct: !!direct || !!picked });
  }
  function placeFollow() {
    var link = selected && !multi.length && !editing ? linkOf(selected) : null;
    if (!link || !selected.isConnected) {
      followButton.style.display = "none";
      return;
    }
    var r = selected.getBoundingClientRect();
    followButton.style.display = "block";
    var below = r.bottom + 34 < window.innerHeight;
    followButton.style.left = Math.max(4, Math.min(window.innerWidth - 130, r.left - 4)) + "px";
    followButton.style.top = (below ? r.bottom + 8 : Math.max(4, r.top - 32)) + "px";
  }
  followButton.addEventListener("click", function (event) {
    event.preventDefault();
    event.stopPropagation();
    var link = selected && linkOf(selected);
    if (link) followLink(link, true);
  });

  var outlineStyle = document.createElement("style");
  outlineStyle.textContent =
    "html.triaina-outlines [data-triaina-edit]{outline:1px dashed rgba(37,99,235,.55)!important;outline-offset:2px!important}" +
    // Images : contour à l'intérieur (souvent dans un cadre qui rogne ce qui dépasse).
    "html.triaina-outlines img[data-triaina-edit],html.triaina-outlines video[data-triaina-edit],html.triaina-outlines [data-triaina-edit][style*='url(']{outline:2px dashed rgba(255,255,255,.85)!important;outline-offset:-6px!important;box-shadow:inset 0 0 0 2px rgba(37,99,235,.55)!important}" +
    "[data-triaina-edit]{cursor:pointer!important}";

  function position(box, el) {
    if (!el || !el.isConnected) {
      box.style.display = "none";
      return;
    }
    var r = el.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) {
      box.style.display = "none";
      return;
    }
    box.style.display = "block";
    box.style.left = r.left - 4 + "px";
    box.style.top = r.top - 4 + "px";
    box.style.width = r.width + 8 + "px";
    box.style.height = r.height + 8 + "px";
    box.classList.toggle("below", r.top < 28);
  }

  // Tant qu'un cadre est affiché, il suit l'élément à chaque image (animations, carrousels).
  var following = false;
  function follow() {
    position(hoverBox, hovered && hovered !== selected ? hovered : null);
    position(selectedBox, selected);
    drawMulti();
    placeResize();
    placeFollow();
    if (hovered || selected) requestAnimationFrame(follow);
    else following = false;
  }

  function place() {
    position(hoverBox, hovered && hovered !== selected ? hovered : null);
    position(selectedBox, selected);
    drawMulti();
    placeResize();
    placeFollow();
    if (toolsItem) placeTools();
    if ((hovered || selected) && !following) {
      following = true;
      requestAnimationFrame(follow);
    }
  }

  var scheduled = false;
  function schedule() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(function () {
      scheduled = false;
      place();
    });
  }

  // Bas de l'en-tête fixe du site (menu collant), pour ne pas y cacher l'élément sélectionné.
  function fixedHeaderBottom() {
    var bottom = 0;
    if (!document.elementsFromPoint) return bottom;
    document.elementsFromPoint(window.innerWidth / 2, 2).forEach(function (el) {
      for (var e = el; e && e !== document.body; e = e.parentElement) {
        var pos = getComputedStyle(e).position;
        if (pos === "fixed" || pos === "sticky") {
          bottom = Math.max(bottom, e.getBoundingClientRect().bottom);
          break;
        }
      }
    });
    return Math.min(bottom, window.innerHeight / 3);
  }

  function boundFrom(target) {
    for (var el = target; el && el !== document.documentElement; el = el.parentElement) {
      if (byElement.has(el)) return el;
      if (twinOf.has(el)) return twinOf.get(el);
    }
    return null;
  }

  var INTERACTIVE = "a[href],button,input,select,textarea,label,summary,[role=button],[role=link],[tabindex]:not([tabindex='-1'])";

  // Zone sous le pointeur, même si un calque décoratif (carrousel, dégradé…) la recouvre.
  // Jamais à travers un lien ou un bouton du site : un clic sur le menu ouvre le menu,
  // pas la photo de fond située dessous.
  function boundAt(event) {
    var el = boundFrom(event.target);
    if (el || !document.elementsFromPoint) return el;
    if (event.target.closest && event.target.closest(INTERACTIVE)) return null;
    var stack = document.elementsFromPoint(event.clientX, event.clientY);
    for (var k = 0; k < stack.length; k++) {
      if (stack[k] === host) continue;
      el = boundFrom(stack[k]);
      if (el) return el;
    }
    return null;
  }

  function labelOf(el) {
    var ids = byElement.get(el) || [];
    if (!ids.length) return "";
    return bindings[ids[0]].label + (editableId(el) !== null && editHint ? " · " + editHint : "");
  }

  // ——— Style réglable (data-triaina-style) : variables CSS --triaina-<nom>, poignée de taille ———
  var styles = {}; // chemin du style → { resize, box }
  var multi = []; // sélection multiple (⌘/Ctrl ou ⇧ + clic), dans l'ordre des clics
  var STYLE_NAME = /^[a-z][a-z0-9_-]{0,30}$/i;
  function styleTargets(path) {
    return Array.prototype.filter.call(document.querySelectorAll("[data-triaina-style]"), function (el) {
      return el.getAttribute("data-triaina-style") === path;
    });
  }
  // Chaque réglage devient une variable CSS (valeurs continues : taille, zoom…) et un attribut data-triaina-<nom>
  // (choix : police, fond…), que la feuille du site exploite. Noms des repères du CMS exclus.
  var RESERVED_STYLE = { item: 1, list: 1, offset: 1, style: 1, edit: 1 };
  function applyStyleVar(el, name, value) {
    if (!STYLE_NAME.test(name) || RESERVED_STYLE[name.toLowerCase()]) return;
    if (value === null || value === undefined || value === "") {
      el.style.removeProperty("--triaina-" + name);
      el.removeAttribute("data-triaina-" + name);
    } else {
      el.style.setProperty("--triaina-" + name, String(value));
      el.setAttribute("data-triaina-" + name, String(value));
    }
  }
  // Poignées : `taille` au coin (changement proportionnel du texte ou de la photo), `largeur` au milieu du bord droit
  // et `hauteur` au milieu du bord bas (taille du cadre). Chacune vise la sélection ou son plus proche ancêtre stylé
  // qui a ce réglage.
  function handleTarget(el, kind) {
    for (var e = el; e && e !== document.documentElement; e = e.parentElement) {
      var path = e.getAttribute && e.getAttribute("data-triaina-style");
      var s = path && styles[path];
      if (s && (kind === "taille" ? s.resize : s.box[kind])) return e;
    }
    return null;
  }
  var resizeHandle = shadow.querySelector(".resize");
  var widthHandle = shadow.querySelector(".gx");
  var heightHandle = shadow.querySelector(".gy");
  var sizeBadge = shadow.querySelector(".size");
  var HANDLES = [
    { kind: "taille", node: resizeHandle },
    { kind: "largeur", node: widthHandle },
    { kind: "hauteur", node: heightHandle },
  ];
  var resizing = null;
  function placeResize() {
    HANDLES.forEach(function (h) {
      var target = resizing ? (resizing.kind === h.kind ? resizing.el : null) : selected && !editing && !multi.length ? handleTarget(selected, h.kind) : null;
      if (!target || !target.isConnected) {
        h.node.style.display = "none";
        return;
      }
      var r = target.getBoundingClientRect();
      var x = h.kind === "hauteur" ? r.left + r.width / 2 : r.right;
      var y = h.kind === "largeur" ? r.top + r.height / 2 : r.bottom;
      h.node.style.display = "block";
      // Toujours dans la fenêtre, même pour un élément pleine largeur (bandeau, titre de section).
      h.node.style.left = Math.max(8, Math.min(x, window.innerWidth - 8)) + "px";
      h.node.style.top = Math.max(8, Math.min(y, window.innerHeight - 8)) + "px";
    });
    if (!resizing) sizeBadge.style.display = "none";
  }
  function px(cs, name) {
    return parseFloat(cs.getPropertyValue(name)) || 0;
  }
  HANDLES.forEach(function (h) {
    h.node.addEventListener("pointerdown", function (event) {
      var el = selected && handleTarget(selected, h.kind);
      if (!el) return;
      event.preventDefault();
      event.stopPropagation();
      var path = el.getAttribute("data-triaina-style");
      var info = h.kind === "taille" ? styles[path].resize : styles[path].box[h.kind];
      h.node.setPointerCapture(event.pointerId);
      var r = el.getBoundingClientRect();
      var state = { kind: h.kind, node: h.node, el: el, path: path, info: info, x: event.clientX, y: event.clientY, width: r.width || 1, height: r.height || 1, factor: 1 };
      if (h.kind === "taille") state.start = Number(info.value) || 100;
      else {
        var cs = getComputedStyle(el);
        var horizontal = info.axis === "x";
        // Bloc centré (marges égales) : il grandit des deux côtés ; le bord suit le pointeur si l'écart compte double.
        var ml = px(cs, "margin-left");
        if (horizontal && ml > 1 && Math.abs(ml - px(cs, "margin-right")) < 2) state.factor = 2;
        // Taille du contenu (sans marges intérieures ni bordures si la feuille du site compte ainsi).
        var inner = horizontal ? r.width : r.height;
        if (cs.boxSizing !== "border-box") {
          inner -= horizontal
            ? px(cs, "padding-left") + px(cs, "padding-right") + px(cs, "border-left-width") + px(cs, "border-right-width")
            : px(cs, "padding-top") + px(cs, "padding-bottom") + px(cs, "border-top-width") + px(cs, "border-bottom-width");
        }
        state.start = info.value === null || info.value === undefined ? (info.px ? Math.round(Math.max(0, inner)) : 100) : Number(info.value);
      }
      state.value = state.start;
      resizing = state;
    });
    h.node.addEventListener("pointermove", function (event) {
      if (!resizing || resizing.node !== h.node) return;
      var info = resizing.info;
      var dx = event.clientX - resizing.x;
      var dy = event.clientY - resizing.y;
      var value;
      if (resizing.kind === "taille") {
        // Vers la droite ou vers le bas : plus grand (un élément pleine largeur s'agrandit en tirant vers le bas).
        value = Math.round(resizing.start * ((resizing.width + dx + dy) / resizing.width));
      } else {
        var horizontal = info.axis === "x";
        var delta = (horizontal ? dx : dy) * resizing.factor;
        var base = horizontal ? resizing.width : resizing.height;
        var raw = info.px ? resizing.start + delta : (resizing.start * (base + delta)) / base;
        var step = Number(info.step) > 0 ? Number(info.step) : 1;
        value = Math.round(raw / step) * step;
      }
      value = Math.max(info.min, Math.min(info.max, value));
      resizing.value = value;
      styleTargets(resizing.path).forEach(function (el) {
        applyStyleVar(el, info.name, value);
      });
      var unit = resizing.kind !== "taille" && info.px ? " px" : " %";
      sizeBadge.textContent = (resizing.kind === "largeur" ? "Largeur " : resizing.kind === "hauteur" ? "Hauteur " : "") + value + unit;
      sizeBadge.style.display = "block";
      sizeBadge.style.left = event.clientX + 14 + "px";
      sizeBadge.style.top = event.clientY + 14 + "px";
      schedule();
    });
    h.node.addEventListener("pointerup", endResize);
    h.node.addEventListener("pointercancel", endResize);
  });
  function endResize() {
    if (!resizing) return;
    var done = resizing;
    resizing = null;
    // Le clic qui suit le lâcher de la poignée ne sélectionne pas l'élément situé dessous (la sélection reste).
    suppressClick = true;
    setTimeout(function () {
      suppressClick = false;
    }, 0);
    sizeBadge.style.display = "none";
    if (done.value !== done.start) post({ type: "style", path: done.path, name: done.info.name, value: done.value });
    schedule();
  }

  // ——— Sélection multiple : ⌘/Ctrl ou ⇧ + clic ajoute ou retire une zone ou un bloc (pour une demande à Claude) ———
  var multiBoxes = [];
  function drawMulti() {
    while (multiBoxes.length < multi.length) {
      var b = document.createElement("div");
      b.className = "box selected multi";
      b.appendChild(document.createElement("span")).className = "n";
      shadow.appendChild(b);
      multiBoxes.push(b);
    }
    multiBoxes.forEach(function (b, i) {
      position(b, multi[i] || null);
      if (multi[i]) b.firstChild.textContent = String(i + 1);
    });
  }
  function describeMulti() {
    var items = [];
    multi.forEach(function (el) {
      if (indexOf.has(el) && byElement.has(el)) items.push({ el: indexOf.get(el) });
      else if (itemPathOf(el)) items.push({ item: itemPathOf(el), label: describeItem(el) });
    });
    return items;
  }
  function clearMulti(notify) {
    if (!multi.length) return;
    multi = [];
    if (notify) post({ type: "multi", items: [] });
    place();
  }
  function toggleMulti(el) {
    if (!multi.length && selected && selected !== el && selected.isConnected) multi.push(selected);
    // Un élément et le bloc qui le contient ne vont pas ensemble : le nouveau remplace l'autre.
    multi = multi.filter(function (m) {
      return m === el || !(m.contains(el) || el.contains(m));
    });
    var i = multi.indexOf(el);
    if (i >= 0) multi.splice(i, 1);
    else multi.push(el);
    if (multi.length <= 1) {
      // Un seul élément : retour à la sélection simple.
      var only = multi[0] || null;
      multi = [];
      post({ type: "multi", items: [] });
      if (only && byElement.has(only)) selectElement(only);
      else if (only) selectItem(only);
      else {
        selected = null;
        place();
      }
      return;
    }
    selected = multi[multi.length - 1];
    place();
    post({ type: "multi", items: describeMulti() });
  }

  // Éléments de liste qui contiennent `el` (lui compris), du plus extérieur au plus intérieur : fil d'Ariane de la
  // sélection (« Section › Bloc › Titre »), et sélection d'un bloc entier (clic dans le vide, Échap pour remonter).
  function itemChain(el) {
    var chain = [];
    for (var e = el; e && e !== document.documentElement; e = e.parentElement) {
      var path = e.getAttribute && e.getAttribute("data-triaina-item");
      if (path) chain.unshift({ item: path, label: describeItem(e) });
    }
    return chain;
  }
  // Style réglable de l'élément ou de son plus proche ancêtre stylé : affiché dans le panneau de l'éditeur.
  function styleOfElement(el) {
    for (var e = el; e && e !== document.documentElement; e = e.parentElement) {
      var path = e.getAttribute && e.getAttribute("data-triaina-style");
      if (path) return path;
    }
    return null;
  }
  function selectElement(el) {
    clearMulti(false);
    selected = el;
    place();
    post({ type: "select", el: indexOf.get(el), chain: itemChain(el), sty: styleOfElement(el) });
  }
  function selectItem(el) {
    clearMulti(false);
    selected = el;
    place();
    post({ type: "select-item", item: itemPathOf(el), label: describeItem(el), chain: itemChain(el), sty: styleOfElement(el) });
  }
  // Niveau au-dessus de la sélection : le plus proche ancêtre qui est une zone modifiable ou un élément de liste.
  function parentLevel(el) {
    for (var e = el && el.parentElement; e && e !== document.body && e !== document.documentElement; e = e.parentElement) {
      if (itemPathOf(e) || byElement.has(e)) return e;
    }
    return null;
  }

  // L'élément porte-t-il un champ visible (texte, image) et pas seulement un attribut (aria-label, href…) ?
  function hasVisibleBinding(el) {
    var ids = byElement.get(el) || [];
    for (var k = 0; k < ids.length; k++) if (bindings[ids[k]] && bindings[ids[k]].mode !== "attr") return true;
    return false;
  }

  // ——— Modification directe du texte (double-clic) ———

  function editableId(el) {
    var ids = byElement.get(el) || [];
    for (var k = 0; k < ids.length; k++) {
      var b = bindings[ids[k]];
      if (b && b.editable && (b.mode === "text" || b.mode === "html")) return ids[k];
    }
    return null;
  }

  function valueOfEdit() {
    if (editing.mode === "text") return (editing.el.textContent || "").replace(/\s+/g, " ").trim();
    var html = editing.el.innerHTML.replace(/(<br\s*\/?>\s*)+$/i, "");
    return html.trim();
  }

  function startEdit(el, id) {
    if (editing) endEdit();
    var mode = bindings[id].mode;
    editing = { el: el, id: id, mode: mode };
    el.setAttribute("contenteditable", mode === "text" ? "plaintext-only" : "true");
    // Navigateurs sans « plaintext-only » : édition simple, le collage reste en texte brut (voir plus bas).
    if (el.contentEditable !== "plaintext-only" && el.contentEditable !== "true") el.setAttribute("contenteditable", "true");
    el.setAttribute("spellcheck", "true");
    el.style.cursor = "text";
    el.focus();
    selected = el;
    place();
  }

  function endEdit() {
    if (!editing) return;
    var done = editing;
    editing = null;
    done.el.removeAttribute("contenteditable");
    done.el.removeAttribute("spellcheck");
    done.el.style.cursor = "";
    post({ type: "edit-end", id: done.id });
  }

  document.addEventListener(
    "dblclick",
    function (event) {
      var el = boundAt(event);
      var id = el ? editableId(el) : null;
      if (id === null) return;
      event.preventDefault();
      event.stopPropagation();
      startEdit(el, id);
    },
    true,
  );

  document.addEventListener(
    "input",
    function (event) {
      if (!editing || !editing.el.contains(event.target)) return;
      var value = valueOfEdit();
      (twinsOf.get(editing.el) || []).forEach(function (twin) {
        applyTo(bindings[editing.id], twin, value);
      });
      post({ type: "edit", id: editing.id, value: value, tag: editing.el.tagName.toLowerCase() });
    },
    true,
  );

  // Collage dans un texte en cours de modification : toujours en texte brut (pas de mise en forme étrangère).
  document.addEventListener(
    "paste",
    function (event) {
      if (!editing || !editing.el.contains(event.target)) return;
      event.preventDefault();
      var text = (event.clipboardData && event.clipboardData.getData("text/plain")) || "";
      document.execCommand("insertText", false, editing.mode === "text" ? text.replace(/\s+/g, " ") : text);
    },
    true,
  );

  document.addEventListener(
    "focusout",
    function (event) {
      if (editing && event.target === editing.el) endEdit();
    },
    true,
  );

  document.addEventListener(
    "keydown",
    function (event) {
      // ⌘+ / ⌘− / ⌘0 : zoom de l'aperçu, réglé par l'éditeur (pas le zoom du navigateur dans le cadre).
      var zoom = zoomShortcut(event);
      if (zoom) {
        event.preventDefault();
        post({ type: "zoom", action: zoom });
        return;
      }
      var field = event.target;
      if (!editing && event.key === "Enter" && !event.isComposing && field && field.tagName === "INPUT" && field.form && !/^(button|checkbox|radio|file|submit|reset)$/i.test(field.type)) {
        event.preventDefault();
        submitForm(field.form);
        return;
      }
      if (editing && (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        endEdit();
        post({ type: "save" });
        return;
      }
      if (editing) {
        // Entrée termine (Maj+Entrée : retour à la ligne dans un texte riche) ; Échap aussi.
        if (event.key === "Escape" || (event.key === "Enter" && !(event.shiftKey && editing.mode === "html"))) {
          event.preventDefault();
          var el = editing.el;
          endEdit();
          el.blur();
        }
        return;
      }
      var typing = event.target && event.target.closest && event.target.closest("input,textarea,select,[contenteditable]");
      if (!typing && multi.length && event.key === "Escape") {
        event.preventDefault();
        var last = selected;
        clearMulti(true);
        if (last && byElement.has(last)) selectElement(last);
        else if (last) selectItem(last);
        return;
      }
      if (!typing && selected && !event.metaKey && !event.ctrlKey && !event.altKey) {
        if (event.key === "Escape") {
          var up = parentLevel(selected);
          if (up) {
            event.preventDefault();
            if (byElement.has(up)) selectElement(up);
            else selectItem(up);
          }
          return;
        }
        if (event.key === "Delete" || event.key === "Backspace") {
          var removable = itemAt(selected);
          var info = removable && lists[listOfPath(itemPathOf(removable))];
          if (removable && info && info.remove) {
            event.preventDefault();
            post({ type: "item", action: "remove", item: itemPathOf(removable) });
          }
          return;
        }
      }
      if (!(event.metaKey || event.ctrlKey)) return;
      var key = event.key.toLowerCase();
      // ⌘S dans la page : enregistrement par l'éditeur (pas « Enregistrer la page » du navigateur).
      if (key === "s") {
        event.preventDefault();
        post({ type: "save" });
        return;
      }
      // ⌘Z / ⇧⌘Z (⌘Y) hors d'un champ : annuler ou rétablir la dernière modification dans l'éditeur.
      if ((key === "z" || key === "y") && !event.altKey && !typing) {
        event.preventDefault();
        post({ type: key === "y" || event.shiftKey ? "redo" : "undo" });
        return;
      }
      if (!selected) return;
      // ⌘C sans texte surligné / ⌘V : copier-coller de la zone sélectionnée.
      if (key === "d") {
        var item = itemAt(selected);
        if (item) {
          event.preventDefault();
          post({ type: "item", action: "duplicate", item: itemPathOf(item) });
        }
        return;
      }
      if (key === "c" && String(window.getSelection ? window.getSelection() : "") === "") {
        event.preventDefault();
        post({ type: "copy", el: indexOf.get(selected) });
      } else if (key === "v") {
        event.preventDefault();
        post({ type: "paste", el: indexOf.get(selected) });
      }
    },
    true,
  );

  document.addEventListener(
    "mousemove",
    function (event) {
      if (!dragging && !editing) {
        // Survol de la barre d'outils elle-même (cible = hôte de l'ombre) : on la garde.
        if (event.target !== host) {
          var item = itemAt(event.target);
          // On garde la barre d'un élément tant que le pointeur reste près de lui (le temps d'aller jusqu'à la
          // barre, placée juste au-dessus) : sinon elle sauterait vers la section qui le contient.
          if (item !== toolsItem && toolsItem && toolsItem.isConnected && (!item || item.contains(toolsItem))) {
            var r = toolsItem.getBoundingClientRect();
            if (event.clientX >= r.left - 12 && event.clientX <= r.right + 12 && event.clientY >= r.top - 40 && event.clientY <= r.bottom + 12) item = toolsItem;
          }
          if (item !== toolsItem) {
            if (item) showTools(item);
            else hideTools();
          }
        }
      }
      var el = boundAt(event);
      if (el === hovered) return;
      hovered = el;
      hoverLabel.textContent = el ? labelOf(el) : "";
      place();
    },
    true,
  );

  document.addEventListener(
    "click",
    function (event) {
      // Clic sur les commandes de l'aperçu (barre d'outils, « Ouvrir la page ») : elles le traitent elles-mêmes.
      if (event.target === host) return;
      if (suppressClick) {
        suppressClick = false;
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      var link = event.target.closest && event.target.closest("a[href]");
      if (editing && editing.el.contains(event.target)) {
        if (link) event.preventDefault();
        return;
      }
      var el = boundAt(event);
      // Commandes du site (flèches et points d'un curseur, question d'un accordéon, onglets) : elles gardent leur effet
      // dans l'aperçu. Un texte modifiable dedans est sélectionné en plus ; un simple libellé accessible (@aria-label) non.
      var control = event.target.closest && event.target.closest("button,summary,[role=button],[role=tab]");
      if (control && !link) {
        if (control.form && control.matches("button[type=submit],button:not([type]),input[type=submit]")) {
          event.preventDefault();
          submitForm(control.form);
        }
        if (el && control.contains(el) && hasVisibleBinding(el)) selectElement(el);
        return;
      }
      // Sélection multiple : ⇧ + clic partout, ⌘/Ctrl + clic hors des liens (⌘ + clic sur un lien : on suit le lien).
      var adding = event.shiftKey || ((event.metaKey || event.ctrlKey) && !link);
      var picked = el || (!link && !(event.target.closest && event.target.closest("input,select,textarea,label")) && itemAt(event.target));
      if (adding && picked && !editing) {
        event.preventDefault();
        event.stopPropagation();
        toggleMulti(picked);
        return;
      }
      // Zone modifiable : on la sélectionne (⌘/Ctrl + clic sur un lien : on suit le lien).
      if (el && !(link && (event.metaKey || event.ctrlKey))) {
        event.preventDefault();
        event.stopPropagation();
        selectElement(el);
        return;
      }
      // Clic dans le vide d'un bloc (section, carte…) : le bloc entier est sélectionné.
      var field = event.target.closest && event.target.closest("input,select,textarea,label");
      var block = !link && !field && itemAt(event.target);
      if (block) {
        event.preventDefault();
        event.stopPropagation();
        selectItem(block);
        return;
      }
      // Lien : l'éditeur ouvre la page correspondante (l'aperçu, lui, ne navigue jamais seul).
      if (!link || link.getAttribute("href").charAt(0) === "#") return;
      event.preventDefault();
      event.stopPropagation();
      followLink(link, event.metaKey || event.ctrlKey);
    },
    true,
  );

  window.addEventListener("scroll", schedule, { capture: true, passive: true });
  window.addEventListener("resize", schedule);


  // ——— Éléments de liste : dupliquer, déplacer (glisser-déposer), supprimer ———
  //
  // Le site repère chaque élément d'une liste éditable : data-triaina-item="grill.boutons.1" sur l'élément racine,
  // data-triaina-list="grill.boutons" sur son conteneur. L'éditeur dit quelles listes sont modifiables (et leur
  // forme : on ne dépose un élément que dans une liste de même forme). Chaque opération est faite par l'éditeur
  // dans le contenu, puis rejouée ici sur la page (clone, déplacement, retrait), et les repères sont renumérotés.

  var lists = {}; // chemin de liste → { shape, dup }
  var dragging = null;
  // Position libre (data-triaina-offset) : autorisée par l'éditeur en vue ordinateur seulement.
  var freeMove = false;
  function offsetPathOf(el) {
    return el && el.getAttribute ? el.getAttribute("data-triaina-offset") : null;
  }
  function currentOffset(el) {
    var style = getComputedStyle(el);
    return { x: parseFloat(style.getPropertyValue("--triaina-x")) || 0, y: parseFloat(style.getPropertyValue("--triaina-y")) || 0 };
  }
  function setOffset(el, x, y) {
    el.style.setProperty("--triaina-x", x + "px");
    el.style.setProperty("--triaina-y", y + "px");
  }
  // Élément déplaçable sous le pointeur : le plus profond qui est un élément de liste ou qui a une position libre.
  function draggableAt(target) {
    for (var el = target; el && el !== document.documentElement; el = el.parentElement) {
      var path = itemPathOf(el);
      if ((path && lists[listOfPath(path)]) || (freeMove && offsetPathOf(el))) return el;
    }
    return null;
  }
  var removedNodes = {}; // pour « Annuler » une suppression : chemin de l'élément → nœud retiré
  var TEMP_INDEX = 987654;

  function itemPathOf(el) {
    return el && el.getAttribute ? el.getAttribute("data-triaina-item") : null;
  }
  function listOfPath(path) {
    var k = path.lastIndexOf(".");
    return k > 0 && /^\d+$/.test(path.slice(k + 1)) ? path.slice(0, k) : null;
  }
  function indexOfPath(path) {
    return Number(path.slice(path.lastIndexOf(".") + 1));
  }
  function itemsOf(list) {
    return Array.prototype.filter.call(document.querySelectorAll("[data-triaina-item]"), function (el) {
      return listOfPath(itemPathOf(el)) === list && !el.closest("[class*='duplicate'],[class*='clone']");
    });
  }
  function containerOf(list) {
    var items = itemsOf(list);
    if (items.length) return items[0].parentElement;
    return document.querySelector('[data-triaina-list="' + list.replace(/"/g, "") + '"]');
  }
  // Élément de liste modifiable le plus proche sous le pointeur (le plus profond : un bouton dans une section).
  function itemAt(target) {
    for (var el = target; el && el !== document.documentElement; el = el.parentElement) {
      var path = itemPathOf(el);
      if (path && lists[listOfPath(path)]) return el;
    }
    return null;
  }

  // Réécrit un préfixe de chemin (« grill.boutons.1 ») dans les repères d'un sous-arbre.
  function retag(root, from, to) {
    var nodes = [root].concat(Array.prototype.slice.call(root.querySelectorAll("[data-triaina],[data-triaina-item],[data-triaina-list],[data-triaina-offset],[data-triaina-style]")));
    nodes.forEach(function (node) {
      ["data-triaina", "data-triaina-item", "data-triaina-list", "data-triaina-offset", "data-triaina-style"].forEach(function (name) {
        var value = node.getAttribute(name);
        if (!value) return;
        var next = value
          .split(/\s+/)
          .map(function (token) {
            if (token === from) return to;
            var c = token.charAt(from.length);
            return token.indexOf(from) === 0 && (c === "." || c === "@") ? to + token.slice(from.length) : token;
          })
          .join(" ");
        if (next !== value) node.setAttribute(name, next);
      });
    });
  }
  // Les index de la page sont ceux du contenu, pas des positions : un élément non affiché (bouton sans lien, élément
  // masqué pendant une saison) laisse un trou. On retrouve donc les éléments par leur chemin et on décale les index.
  function itemByPath(path) {
    var list = listOfPath(path);
    return list ? itemsOf(list).filter(function (el) {
      return itemPathOf(el) === path;
    })[0] || null : null;
  }
  // Décale de `delta` les éléments de `list` dont l'index est >= `start` (deux passes : pas de collision).
  function shiftList(list, start, delta) {
    var moved = itemsOf(list).filter(function (el) {
      return indexOfPath(itemPathOf(el)) >= start;
    });
    moved.forEach(function (el) {
      retag(el, itemPathOf(el), list + ".\u0001" + (indexOfPath(itemPathOf(el)) + delta));
    });
    moved.forEach(function (el) {
      var value = itemPathOf(el);
      retag(el, value, value.replace(".\u0001", "."));
    });
  }
  // Place un nœud dans la page avant le premier élément d'index >= `index` (après le dernier, sinon dans le conteneur).
  function insertAt(list, index, node) {
    var items = itemsOf(list);
    var before = items.filter(function (el) {
      return indexOfPath(itemPathOf(el)) >= index;
    })[0];
    if (before) before.parentElement.insertBefore(node, before);
    else if (items.length) items[items.length - 1].insertAdjacentElement("afterend", node);
    else {
      var container = containerOf(list);
      if (!container) return false;
      container.appendChild(node);
    }
    return true;
  }
  function freshClone(el) {
    var copy = el.cloneNode(true);
    [copy].concat(Array.prototype.slice.call(copy.querySelectorAll("[id]"))).forEach(function (node) {
      if (node.id) node.removeAttribute("id");
    });
    return copy;
  }

  // Opérations demandées par l'éditeur (après modification du contenu).
  function applyStructure(op) {
    endEdit();
    if (op.op === "duplicate" || op.op === "insert-clone") {
      var source = itemByPath(op.source);
      if (!source || !(itemsOf(op.list).length || containerOf(op.list))) return false;
      var copy = freshClone(source);
      shiftList(op.list, op.index, 1);
      retag(copy, op.source, op.list + "." + op.index);
      if (!insertAt(op.list, op.index, copy)) return false;
    } else if (op.op === "remove") {
      var target = itemByPath(op.item);
      if (!target) return false;
      removedNodes[op.item] = target;
      target.remove();
      shiftList(listOfPath(op.item), indexOfPath(op.item) + 1, -1);
    } else if (op.op === "restore") {
      var node = removedNodes[op.item];
      if (!node) return false;
      delete removedNodes[op.item];
      shiftList(listOfPath(op.item), indexOfPath(op.item), 1);
      insertAt(listOfPath(op.item), indexOfPath(op.item), node);
    } else if (op.op === "move") {
      var moving = itemByPath(op.item);
      if (!moving || !(itemsOf(op.list).length || containerOf(op.list))) return false;
      moving.remove();
      shiftList(listOfPath(op.item), indexOfPath(op.item) + 1, -1);
      retag(moving, op.item, op.list + "." + TEMP_INDEX);
      shiftList(op.list, op.index, 1);
      retag(moving, op.list + "." + TEMP_INDEX, op.list + "." + op.index);
      insertAt(op.list, op.index, moving);
    } else return false;
    hideTools();
    selected = null;
    place();
    // La page a changé : nouvelle description pour l'éditeur (liaisons recalculées sur les valeurs en cours).
    setTimeout(scan, 30);
    return true;
  }

  // Barre d'outils de l'élément survolé (dans l'ombre DOM : aucun conflit avec les styles du site).
  var toolsItem = null;
  var tools = document.createElement("div");
  tools.className = "tools";
  tools.innerHTML =
    '<button type="button" data-act="drag" title="Glisser pour déplacer" aria-label="Déplacer">⠿</button>' +
    '<button type="button" data-act="duplicate" title="Dupliquer (⌘D)" aria-label="Dupliquer">⧉</button>' +
    '<button type="button" data-act="remove" title="Supprimer" aria-label="Supprimer">✕</button>';
  var dropLine = document.createElement("div");
  dropLine.className = "drop";

  function showTools(el) {
    toolsItem = el;
    var info = lists[listOfPath(itemPathOf(el))] || {};
    tools.querySelector('[data-act="duplicate"]').style.display = info.dup ? "" : "none";
    tools.querySelector('[data-act="remove"]').style.display = info.remove ? "" : "none";
    placeTools();
  }
  function hideTools() {
    toolsItem = null;
    tools.style.display = "none";
  }
  function placeTools() {
    if (!toolsItem || !toolsItem.isConnected) return hideTools();
    var r = toolsItem.getBoundingClientRect();
    tools.style.display = "flex";
    tools.style.left = Math.max(4, Math.min(window.innerWidth - 110, r.right - 104)) + "px";
    tools.style.top = Math.max(4, r.top - 30) + "px";
  }

  tools.addEventListener("click", function (event) {
    var button = event.target.closest && event.target.closest("button");
    if (!button || !toolsItem) return;
    event.preventDefault();
    event.stopPropagation();
    var act = button.getAttribute("data-act");
    if (act === "duplicate" || act === "remove") post({ type: "item", action: act, item: itemPathOf(toolsItem) });
  });

  // Glisser-déposer : on part de la poignée ⠿, on dépose avant / après un élément d'une liste de même forme.
  function orientation(list) {
    var items = itemsOf(list);
    if (items.length < 2) return "y";
    var a = items[0].getBoundingClientRect();
    var b = items[1].getBoundingClientRect();
    return Math.abs(a.top - b.top) < Math.min(a.height, b.height) / 2 ? "x" : "y";
  }
  function dropTargetAt(x, y) {
    var shape = lists[dragging.list].shape;
    var stack = document.elementsFromPoint ? document.elementsFromPoint(x, y) : [];
    for (var k = 0; k < stack.length; k++) {
      if (stack[k] === host) continue;
      for (var el = stack[k]; el && el !== document.documentElement; el = el.parentElement) {
        var path = itemPathOf(el);
        var list = path && listOfPath(path);
        if (list && lists[list] && lists[list].shape === shape && !dragging.el.contains(el)) {
          var r = el.getBoundingClientRect();
          var axis = orientation(list);
          var after = axis === "x" ? x > r.left + r.width / 2 : y > r.top + r.height / 2;
          return { list: list, index: indexOfPath(path) + (after ? 1 : 0), rect: r, axis: axis, after: after };
        }
        var empty = el.getAttribute && el.getAttribute("data-triaina-list");
        if (empty && lists[empty] && lists[empty].shape === shape && !itemsOf(empty).length) {
          return { list: empty, index: 0, rect: el.getBoundingClientRect(), axis: "y", after: false };
        }
      }
    }
    return null;
  }
  // Étiquette qui suit le pointeur pendant le glisser-déposer.
  var ghost = document.createElement("div");
  ghost.className = "ghost";
  function describeItem(el) {
    var ids = byElement.get(el) || [];
    var inner = el.querySelector && el.querySelector("[data-triaina-edit]");
    var label = ids.length ? bindings[ids[0]].label : inner && byElement.get(inner) ? bindings[byElement.get(inner)[0]].label : "";
    if (label) return label;
    if (el.tagName === "IMG") return "Image";
    return (el.textContent || "").replace(/\s+/g, " ").trim().slice(0, 40) || "Élément";
  }
  var guideV = document.createElement("div");
  guideV.className = "guide v";
  var guideH = document.createElement("div");
  guideH.className = "guide h";
  var SNAP = 6;
  // Axes vers lesquels un élément placé librement s'aimante : centre du bloc parent et de la section, bords du parent.
  function snapAxes(el) {
    var parent = el.parentElement;
    var section = el.closest("section") || parent;
    var axes = { x: [], y: [], frame: (section || parent).getBoundingClientRect() };
    [parent, section].forEach(function (box) {
      if (!box) return;
      var r = box.getBoundingClientRect();
      axes.x.push({ at: r.left + r.width / 2, kind: "center" }, { at: r.left, kind: "start" }, { at: r.right, kind: "end" });
      axes.y.push({ at: r.top + r.height / 2, kind: "center" });
    });
    return axes;
  }
  function hideGuides() {
    guideV.style.display = "none";
    guideH.style.display = "none";
  }
  function startDrag(el, x, y) {
    hideTools();
    endEdit();
    var path = itemPathOf(el);
    var base = currentOffset(el);
    dragging = { el: el, path: path, list: path && lists[listOfPath(path)] ? listOfPath(path) : null, offset: offsetPathOf(el), target: null, x: x, y: y, startX: x, startY: y, baseX: base.x, baseY: base.y, free: false, startScroll: window.scrollY, dx: 0, dy: 0, rect: el.getBoundingClientRect(), axes: snapAxes(el) };
    el.style.opacity = "0.35";
    document.documentElement.style.cursor = "grabbing";
    document.documentElement.style.userSelect = "none";
    if (window.getSelection) window.getSelection().removeAllRanges();
    dragging.label = describeItem(el);
    ghost.textContent = "⠿ " + dragging.label;
    ghost.style.display = "block";
    moveGhost(x, y);
    requestAnimationFrame(autoScroll);
  }
  function moveGhost(x, y) {
    ghost.style.left = Math.min(x + 14, window.innerWidth - 240) + "px";
    ghost.style.top = y + 14 + "px";
  }
  // Défilement automatique près des bords : on peut déposer plus haut ou plus bas que l'écran.
  function autoScroll() {
    if (!dragging) return;
    var edge = 70;
    var dy = dragging.y < edge ? -14 : dragging.y > window.innerHeight - edge ? 14 : 0;
    if (dy) {
      window.scrollBy(0, dy);
      showDropTarget(dragging.x, dragging.y, dragging.alt);
    }
    requestAnimationFrame(autoScroll);
  }
  tools.addEventListener("pointerdown", function (event) {
    var button = event.target.closest && event.target.closest('[data-act="drag"]');
    if (!button || !toolsItem) return;
    event.preventDefault();
    startDrag(toolsItem, event.clientX, event.clientY);
  });

  // Glisser directement l'élément (pas seulement sa poignée) : un appui suivi d'un mouvement de quelques pixels.
  // Sans mouvement, c'est un clic normal (sélection) ; un double-clic reste l'écriture dans la page.
  var pending = null;
  var suppressClick = false;
  document.addEventListener(
    "pointerdown",
    function (event) {
      if (editing || dragging || event.button !== 0 || event.target === host) return;
      var item = draggableAt(event.target);
      if (item) pending = { el: item, x: event.clientX, y: event.clientY };
    },
    true,
  );
  // Pas de glisser natif du navigateur (images, liens) sur les éléments déplaçables.
  document.addEventListener(
    "dragstart",
    function (event) {
      if (draggableAt(event.target)) event.preventDefault();
    },
    true,
  );
  function showDropTarget(x, y, alt) {
    var target = dragging.list && !alt ? dropTargetAt(x, y) : null;
    // Lâcher sur sa propre place n'a pas d'effet sur l'ordre : c'est alors un placement libre.
    if (target && target.list === dragging.list && (target.index === indexOfPath(dragging.path) || target.index === indexOfPath(dragging.path) + 1)) target = null;
    dragging.target = target;
    dragging.free = !target && Boolean(dragging.offset) && freeMove;
    ghost.textContent = (target ? "⇅ Réordonner · " : dragging.free ? "✥ Position libre · " : "⠿ ") + dragging.label;
    // L'élément suit le pointeur (placement libre) ou reste en place (réordonner).
    var scrolled = window.scrollY - dragging.startScroll;
    var dx = dragging.free ? x - dragging.startX : 0;
    var dy = dragging.free ? y - dragging.startY + scrolled : 0;
    hideGuides();
    if (dragging.free) {
      // Aimantation : le centre (ou un bord) de l'élément s'aligne sur un axe proche, une ligne rose le montre.
      var r0 = dragging.rect;
      var frame = dragging.axes.frame;
      var bestX = null;
      dragging.axes.x.forEach(function (axis) {
        var point = axis.kind === "center" ? r0.left + r0.width / 2 + dx : axis.kind === "start" ? r0.left + dx : r0.right + dx;
        var gap = axis.at - point;
        if (Math.abs(gap) <= SNAP && (!bestX || Math.abs(gap) < Math.abs(bestX.gap))) bestX = { gap: gap, at: axis.at };
      });
      if (bestX) {
        dx += bestX.gap;
        guideV.style.cssText = "display:block;left:" + bestX.at + "px;top:" + (frame.top - scrolled) + "px;height:" + frame.height + "px";
      }
      var bestY = null;
      dragging.axes.y.forEach(function (axis) {
        var gap = axis.at - (r0.top + r0.height / 2 + dy - scrolled);
        if (Math.abs(gap) <= SNAP && (!bestY || Math.abs(gap) < Math.abs(bestY.gap))) bestY = { gap: gap, at: axis.at };
      });
      if (bestY) {
        dy += bestY.gap;
        guideH.style.cssText = "display:block;top:" + (bestY.at - scrolled) + "px;left:" + frame.left + "px;width:" + frame.width + "px";
      }
    }
    dragging.dx = dx;
    dragging.dy = dy;
    // Élément agrandi par CSS « zoom » (style réglable) : translate s'applique dans son repère agrandi, on divise
    // pour qu'il suive exactement le pointeur (les sites divisent aussi le décalage enregistré, voir EDITION-VISUELLE.md).
    var z = dragging.el.currentCSSZoom || 1;
    dragging.el.style.translate = dragging.free ? (dragging.baseX + dx) / z + "px " + (dragging.baseY + dy) / z + "px" : "";
    dragging.el.style.opacity = dragging.free ? "0.85" : "0.35";
      if (!target) {
        dropLine.style.display = "none";
        return;
      }
      var r = target.rect;
      dropLine.style.display = "block";
      if (target.axis === "x") {
        dropLine.style.cssText = "display:block;left:" + ((target.after ? r.right : r.left) - 2) + "px;top:" + r.top + "px;width:4px;height:" + r.height + "px";
      } else {
        dropLine.style.cssText = "display:block;left:" + r.left + "px;top:" + ((target.after ? r.bottom : r.top) - 2) + "px;width:" + r.width + "px;height:4px";
      }
  }
  document.addEventListener(
    "pointermove",
    function (event) {
      if (pending && !dragging) {
        if (Math.abs(event.clientX - pending.x) + Math.abs(event.clientY - pending.y) < 7) return;
        var el = pending.el;
        pending = null;
        suppressClick = true;
        startDrag(el, event.clientX, event.clientY);
      }
      if (!dragging) return;
      event.preventDefault();
      dragging.x = event.clientX;
      dragging.y = event.clientY;
      dragging.alt = event.altKey;
      moveGhost(event.clientX, event.clientY);
      showDropTarget(event.clientX, event.clientY, event.altKey);
    },
    true,
  );
  document.addEventListener(
    "pointerup",
    function () {
      pending = null;
      if (!dragging) return;
      var done = dragging;
      dragging = null;
      // Le clic qui suit le lâcher est ignoré ; s'il n'arrive pas (lâcher hors de la page), le suivant ne l'est pas.
      setTimeout(function () {
        suppressClick = false;
      }, 0);
      done.el.style.opacity = "";
      document.documentElement.style.cursor = "";
      document.documentElement.style.userSelect = "";
      ghost.style.display = "none";
      dropLine.style.display = "none";
      hideGuides();
      var t = done.target;
      done.el.style.translate = "";
      if (t) {
        post({ type: "item", action: "move", item: done.path, list: t.list, index: t.index });
        return;
      }
      if (done.free) {
        // Arrondi à 2 px, borné : la position est relative à la place normale de l'élément.
        var clamp = function (v) {
          return Math.max(-1500, Math.min(1500, Math.round(v / 2) * 2));
        };
        var nx = clamp(done.baseX + done.dx);
        var ny = clamp(done.baseY + done.dy);
        setOffset(done.el, nx, ny);
        post({ type: "offset", path: done.offset, x: nx, y: ny });
      } else if (done.offset && !freeMove) post({ type: "offset-refused" });
    },
    true,
  );

  // ——— Déposer une photo de l'ordinateur sur une image de la page ———
  function imageZoneAt(event) {
    var el = boundAt(event);
    if (!el) return null;
    var ids = byElement.get(el) || [];
    // Les droits (lecture seule, champ verrouillé) sont vérifiés par l'éditeur, qui le dit à la personne.
    for (var k = 0; k < ids.length; k++) if (bindings[ids[k]] && bindings[ids[k]].mode === "src") return el;
    return null;
  }
  function hasFiles(event) {
    var types = event.dataTransfer && event.dataTransfer.types;
    return Boolean(types && Array.prototype.indexOf.call(types, "Files") >= 0);
  }
  document.addEventListener(
    "dragover",
    function (event) {
      if (!hasFiles(event)) return;
      event.preventDefault();
      var zone = imageZoneAt(event);
      event.dataTransfer.dropEffect = zone ? "copy" : "none";
      if (zone !== hovered) {
        hovered = zone;
        hoverLabel.textContent = zone ? "Déposer pour remplacer : " + labelOf(zone) : "";
        place();
      }
    },
    true,
  );
  document.addEventListener(
    "drop",
    function (event) {
      if (!hasFiles(event)) return;
      event.preventDefault();
      event.stopPropagation();
      var zone = imageZoneAt(event);
      var file = event.dataTransfer.files && event.dataTransfer.files[0];
      if (!zone || !file) return;
      selectElement(zone);
      post({ type: "drop-file", el: indexOf.get(zone), file: file });
    },
    true,
  );

  // Arborescence des blocs de la page (panneau « Structure » de l'éditeur).
  function sendTree() {
    var items = Array.prototype.map.call(document.querySelectorAll("[data-triaina-item]"), function (el) {
      var chain = itemChain(el);
      return { item: itemPathOf(el), label: describeItem(el), depth: chain.length - 1, parent: chain.length > 1 ? chain[chain.length - 2].item : null };
    });
    post({ type: "tree", items: items.slice(0, 600) });
  }

  // ——— Messages de l'éditeur ———

  window.addEventListener("message", function (event) {
    if (event.source !== window.parent || event.origin !== config.origin) return;
    var message = event.data;
    if (!message || message.channel !== CHANNEL) return;

    if (message.type === "bind") {
      byElement.forEach(function (_, el) {
        el.removeAttribute("data-triaina-edit");
      });
      twinOf.forEach(function (_, el) {
        el.removeAttribute("data-triaina-edit");
      });
      bindings = {};
      byElement = new Map();
      editHint = message.editHint || "";
      message.items.forEach(function (item) {
        var el = els[item.el];
        if (!el) return;
        bindings[item.id] = { el: el, mode: item.mode, attr: item.attr, label: item.label, editable: Boolean(item.editable) };
        var ids = byElement.get(el) || [];
        ids.push(item.id);
        byElement.set(el, ids);
        el.setAttribute("data-triaina-edit", "");
      });
      findTwins();
      lists = message.lists || {};
      sendTree();
    } else if (message.type === "mode") {
      freeMove = Boolean(message.freeMove);
    } else if (message.type === "offsets") {
      (message.items || []).forEach(function (item) {
        Array.prototype.forEach.call(document.querySelectorAll("[data-triaina-offset]"), function (el) {
          if (el.getAttribute("data-triaina-offset") === item.path) setOffset(el, Number(item.x) || 0, Number(item.y) || 0);
        });
      });
    } else if (message.type === "styles") {
      (message.items || []).forEach(function (item) {
        if (!item || typeof item.path !== "string") return;
        var box = {};
        (Array.isArray(item.box) ? item.box : []).forEach(function (b) {
          if (b && (b.name === "largeur" || b.name === "hauteur") && (b.axis === "x" || b.axis === "y")) box[b.name] = b;
        });
        styles[item.path] = { resize: item.resize && STYLE_NAME.test(item.resize.name) ? item.resize : null, box: box };
        if (resizing && resizing.path === item.path) return;
        styleTargets(item.path).forEach(function (el) {
          Object.keys(item.vars || {}).forEach(function (name) {
            applyStyleVar(el, name, item.vars[name]);
          });
        });
      });
      schedule();
    } else if (message.type === "structure") {
      var ok = applyStructure(message);
      if (!ok) post({ type: "structure-failed" });
    } else if (message.type === "set") {
      message.items.forEach(function (item) {
        var binding = bindings[item.id];
        // L'élément en cours de frappe garde son contenu (sinon le curseur sauterait).
        if (binding && !(editing && editing.id === item.id)) apply(binding, item.value);
      });
    } else if (message.type === "select") {
      // Fermeture de la sélection depuis l'éditeur : la sélection multiple part avec elle.
      if (message.el === null) clearMulti(false);
      selected = message.el === null ? null : els[message.el] || null;
      place();
      if (selected && message.scroll) {
        var r = selected.getBoundingClientRect();
        // « top » : sur mobile, le panneau de saisie occupe le bas de l'écran.
        if (message.align === "top") window.scrollBy({ top: r.top - fixedHeaderBottom() - 16, behavior: "smooth" });
        else if (r.top < 60 || r.bottom > window.innerHeight - 60) selected.scrollIntoView({ block: "center", behavior: "smooth" });
      }
    } else if (message.type === "select-item") {
      var target = message.item ? itemByPath(message.item) : null;
      if (target) {
        selected = target;
        place();
        if (message.scroll) target.scrollIntoView({ block: "center", behavior: "smooth" });
      }
    } else if (message.type === "outlines") {
      document.documentElement.classList.toggle("triaina-outlines", Boolean(message.visible));
    } else if (message.type === "rescan") {
      // Demandé par l'éditeur quand il n'a pas reçu la description (page chargée avant qu'il écoute).
      if (started) scan();
    }
  });

  var started = false;
  function start() {
    (document.head || document.documentElement).appendChild(outlineStyle);
    document.documentElement.appendChild(host);
    shadow.appendChild(tools);
    shadow.appendChild(dropLine);
    shadow.appendChild(ghost);
    shadow.appendChild(guideV);
    shadow.appendChild(guideH);
    document.documentElement.addEventListener("mouseleave", function () {
      hovered = null;
      place();
    });
    // Laisse aux scripts du site le temps de construire la page (carrousels, menus…).
    setTimeout(function () {
      started = true;
      scan();
    }, 300);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
