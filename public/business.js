// Stranica /za-firme: iz obrasca slaže adresu zaslona, pregled i kod za ugradnju.
const setup = document.getElementById('setup');
function update() {
  const values = new FormData(setup), slug = values.get('stanica');
  document.getElementById('result').hidden = !slug;
  if (!slug) return;
  const query = new URLSearchParams();
  for (const name of ['hod', 'naslov', 'linije', 'tema', 'lang']) {
    const value = String(values.get(name) ?? '').trim();
    if (value && value !== '0') query.set(name, value);
  }
  const path = `/zaslon/${slug}${query.size ? `?${query}` : ''}`, url = location.origin + path;
  const preview = document.getElementById('preview');
  if (preview.getAttribute('src') !== path) preview.setAttribute('src', path);
  document.getElementById('open').href = path;
  document.getElementById('link').value = url;
  document.getElementById('embed').value = `<iframe src="${url.replace(/&/g, '&amp;')}" title="Polasci ZET-a uživo" width="100%" height="520" style="border:0" loading="lazy"></iframe>`;
}
setup.addEventListener('change', update);
setup.addEventListener('submit', event => event.preventDefault());
for (const area of document.querySelectorAll('textarea')) area.addEventListener('focus', () => area.select());
update();
