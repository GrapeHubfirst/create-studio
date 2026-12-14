import '/i18n.js';
// The logo mark, defined once for every page and the favicon. Every mark on the site is <svg><use href="#mark"/></svg>,
// so switching the logo is the one line below. 'bars' is three stacked platinum bars (DESIGN.md's placeholder, in use);
// 's' is two offset chrome capsules forming an S (the alternative, defined but unused).
const LOGO = 'bars';

const SHAPES = {
  bars: '<rect x="4" y="5" width="32" height="8" rx="4"/><rect x="9" y="16" width="27" height="8" rx="4"/><rect x="4" y="27" width="32" height="8" rx="4"/>',
  s: '<rect x="9" y="3" width="11" height="22" rx="5.5"/><rect x="20" y="15" width="11" height="22" rx="5.5"/>',
};
const STOPS = [[0, '#FAFAFB'], [0.3, '#D4D5D8'], [0.5, '#8E9095'], [0.66, '#CDCED1'], [0.84, '#F0F0F2'], [1, '#9FA1A6']];
const gradient = (id) => `<linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1">${STOPS.map(([o, c]) => `<stop offset="${o}" stop-color="${c}"/>`).join('')}</linearGradient>`;
const filled = (shape, id) => SHAPES[shape].replace(/<rect /g, `<rect fill="url(#${id})" `);

const defs = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
defs.setAttribute('width', '0'); defs.setAttribute('height', '0'); defs.setAttribute('aria-hidden', 'true');
defs.style.position = 'absolute';
defs.innerHTML = `<defs>${gradient('cs-chrome')}</defs>
  <symbol id="mark" viewBox="0 0 40 40">${filled(LOGO, 'cs-chrome')}</symbol>
  <symbol id="mark-bars" viewBox="0 0 40 40">${filled('bars', 'cs-chrome')}</symbol>
  <symbol id="mark-s" viewBox="0 0 40 40">${filled('s', 'cs-chrome')}</symbol>`;
document.body.prepend(defs);

const icon = document.querySelector('link[rel="icon"]') || Object.assign(document.createElement('link'), { rel: 'icon' });
icon.type = 'image/svg+xml';
// The tab icon is the mark in plain white (Christian, 2026-11-11).
icon.href = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40">${SHAPES[LOGO].replace(/<rect /g, '<rect fill="#FFFFFF" ')}</svg>`)}`;
document.head.append(icon);
