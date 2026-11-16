/* Load the installed, unchanged company logo without network calls.
   Missing assets leave a plain SMD wordmark, never a counterfeit icon. */
(() => {
  for (const node of document.querySelectorAll('[data-smd-brand]')) {
    const img = node.querySelector('img.smd-official-logo');
    if (!img) continue;
    const ready = () => { img.hidden = false; node.classList.add('brand-loaded'); };
    const failed = () => { img.hidden = true; node.classList.remove('brand-loaded'); };
    img.addEventListener('load', ready);
    img.addEventListener('error', failed);
    if (img.complete) { if (img.naturalWidth > 0) ready(); else failed(); }
  }
})();
