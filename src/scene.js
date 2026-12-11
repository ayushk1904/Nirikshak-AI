// A local, vector recreation of the reference's overhead yard illustration.
// Object positions change with the indexed frame; the underlying site stays fixed.
export function yardScene(frame, { compact = false } = {}) {
  const tree = (x, y, r, i) => `<g transform="translate(${x} ${y}) rotate(${i * 39})"><path d="M${-r} 0L${-r * .6} ${-r * .8}L0 ${-r}L${r * .8} ${-r * .65}L${r} ${r * .2}L${r * .5} ${r * .85}L${-r * .5} ${r}Z" fill="#1a241a"/><path d="M${-r * .83} 0L${-r * .45} ${-r * .65}L${r * .1} ${-r * .8}L${r * .7} ${-r * .45}L${r * .76} ${r * .3}L${r * .2} ${r * .68}L${-r * .7} ${r * .5}Z" fill="#3a442c"/><path d="M${-r * .5} ${-r * .1}L${-r * .2} ${-r * .5}L${r * .35} ${-r * .55}L${r * .5} 0L0 ${r * .32}Z" fill="#495137" opacity=".65"/></g>`;
  const truck = frame.object === 'Blue Ford F150';
  const person = frame.object === 'Person';
  const smoke = frame.object === 'Smoke';
  const [x, y] = frame.zone === 'Garage' ? [468, 244] : frame.zone === 'Courtyard' ? [730, 216] : [590, 267];
  const object = truck ? `<g transform="translate(${x} ${y})"><rect x="-25" y="-12" width="50" height="25" rx="4" fill="#121b1c"/><rect x="-21" y="-14" width="42" height="28" rx="3" fill="#44748b" stroke="#7395a1"/><rect x="-18" y="-10" width="18" height="20" fill="#34596d"/><rect x="4" y="-10" width="10" height="20" fill="#91a6a1"/><path d="M-24-12h10m0 26h-10m35-26h10m0 26H11" stroke="#121b1c" stroke-width="5"/><path d="M-31-21h-9v12m0 21v11h10m61-44h9v12m0 21v11H30" fill="none" stroke="#b7dacd" stroke-width="2"/></g>` : person ? `<g transform="translate(${590 + (frame.id % 3) * 2} 267)"><path d="M-14-20h-10v10m0 18v10h10m24-38h10v10m0 18v10H10" stroke="#ecc17f" stroke-width="2" fill="none"/><g stroke="#f3c683" stroke-width="2" stroke-linecap="round"><circle cy="-10" r="3" fill="#f3c683" stroke="none"/><path d="M0-6v9m0-6l-4 5m4-5l4 5M0 3l-3 8M0 3l3 8"/></g></g>` : '';
  return `<div class="yard-scene${compact ? ' compact' : ''}" role="img" aria-label="Overhead optical frame of Northline Yard. ${frame.caption}">
  <svg viewBox="0 0 1120 382" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="xMidYMid slice">
  <defs>
    <pattern id="roof" width="28" height="12" patternUnits="userSpaceOnUse"><rect width="28" height="12" fill="#41493e"/><path d="M0 0v12m14-12v12" stroke="#242f28" stroke-width="3"/><path d="M4 0v12m14-12v12" stroke="#6c715b" stroke-width="1"/></pattern>
    <pattern id="fence" width="8" height="8" patternUnits="userSpaceOnUse"><path d="M0 0v8m4-8v8" stroke="#777d5c" stroke-width="1" opacity=".55"/></pattern>
    <radialGradient id="glow"><stop stop-color="#d3b366" stop-opacity=".45"/><stop offset="1" stop-color="#d3b366" stop-opacity="0"/></radialGradient>
    <linearGradient id="beam" x1="0" x2="0" y1="0" y2="1"><stop stop-color="#dfbe70" stop-opacity=".4"/><stop offset="1" stop-color="#dfbe70" stop-opacity="0"/></linearGradient>
    <pattern id="gravel" width="44" height="38" patternUnits="userSpaceOnUse"><path d="M5 18h1m14-9h1m17 21h1" stroke="#79816a" opacity=".12"/></pattern>
  </defs>
  <rect width="1120" height="382" fill="#293326"/>
  <path d="M0 0h1120v320L1000 309 923 299H72L0 303Z" fill="#303829"/>
  ${Array.from({ length: 5 }, (_, i) => tree(12, 34 + i * 82, 44, i)).join('')}
  ${Array.from({ length: 8 }, (_, i) => tree(1015 + i % 2 * 75, 14 + i * 40, 58, i)).join('')}
  <path d="M68 30H954V304H68Z" fill="#111a14" opacity=".65"/>
  <rect x="76" y="24" width="867" height="268" fill="#3c4234" stroke="#686f51" stroke-width="5"/>
  <rect x="83" y="31" width="853" height="253" fill="#393f33"/>
  <path d="M526 40H930V219H519Z" fill="#45493a"/><path d="M84 218H935v66H84Z" fill="#343c30"/>
  <path d="M83 33H936V285H83Z" fill="url(#gravel)"/>
  <g fill="none" stroke="#666e53" opacity=".48" stroke-width="1.5">
  <path d="M565 48v55h257V48m-214 0v55m43-55v55m43-55v55m43-55v55m43-55v55M105 237h285v44m-238-44v44m48-44v44m48-44v44m48-44v44m48-44v44M108 192h88m35 0h87m35 0h88M491 247h47m181-7h169M747 160h64m-117 35h117"/>
  </g>
  <g fill="none" stroke="#232e24" stroke-width="1" opacity=".5"><path d="M537 128l24 15-3 44 17 10-4 42 8 17M400 209l20 16-2 38 23 12m-6-29h110M929 134l-24 18 2 23-19 11 1 31-10 13m-120-80l-18-7-16 7-18-5-21 11m-25 84l35-9 8 4 39-7"/><path d="M635 200q-20 24-16 51m25-47q-16 22-13 47" stroke-width="3"/></g>
  <path d="M115 48H534V199L515 217H116Z" fill="#161f16" opacity=".7"/>
  <rect x="109" y="35" width="410" height="151" fill="url(#roof)" stroke="#717762" stroke-width="5"/>
  <rect x="115" y="40" width="398" height="140" fill="none" stroke="#202d23" stroke-width="2"/>
  <path d="M114 105h400" stroke="#1e2b22" stroke-width="5"/><path d="M114 104h400" stroke="#8a8e70" stroke-width="1.5"/>
  <g fill="#1b281e"><path d="M158 63h48v21h-48zm250 67h43v24h-43z"/></g>
  <g fill="#737a5b" stroke="#303e2d" stroke-width="2"><rect x="155" y="58" width="44" height="17"/><rect x="407" y="124" width="35" height="23"/><rect x="299" y="58" width="11" height="13"/></g>
  <g stroke="#343e2e" stroke-width="2"><path d="M160 63h34m-34 5h34m-34 5h34m218 57h24m-24 5h24m-24 5h24"/></g>
  <rect x="835" y="50" width="86" height="90" fill="#18231a" opacity=".7"/><rect x="831" y="39" width="80" height="87" fill="url(#roof)" stroke="#72785b" stroke-width="4"/>
  <rect x="843" y="62" width="32" height="28" fill="#1b281e"/><rect x="842" y="57" width="29" height="25" fill="#858966" stroke="#35432d" stroke-width="2"/><circle cx="856" cy="69" r="8" fill="#3c4c36"/><path d="M851 64l10 10m0-10l-10 10" stroke="#1e2d21"/>
  <g fill="#394b2e" stroke="#687253" stroke-width="2"><rect x="872" y="157" width="41" height="23"/><rect x="872" y="186" width="41" height="22"/></g>
  <g stroke="#1e301e" stroke-width="3"><path d="M878 162v14m8-14v14m8-14v14m8-14v14m-24 14v14m8-14v14m8-14v14m8-14v14"/></g>
  <g fill="#525d40" stroke="#2d3929"><circle cx="892" cy="231" r="6"/><circle cx="908" cy="231" r="6"/></g>
  <g fill="#777d53" stroke="#343f2d" stroke-width="2"><path d="M837 241h18v17h-18z"/><path d="M842 241v17m7-17v17m-12-9h18"/><rect x="664" y="274" width="12" height="12"/></g>
  <g fill="#242f23" stroke="#566047"><path d="M588 157h20v20h-20zm305 100h29v12h-29z"/></g>
  <g stroke="#535e45" opacity=".6"><path d="M591 162h13m-13 4h13m-13 4h13m292 91v6m5-6v6m5-6v6m5-6v6"/></g>
  <path d="M246 190l-49 76h101Z" fill="url(#beam)"/><path d="M488 190l-48 70h96Z" fill="url(#beam)"/>
  <ellipse cx="248" cy="229" rx="73" ry="57" fill="url(#glow)"/><ellipse cx="489" cy="228" rx="66" ry="53" fill="url(#glow)"/><ellipse cx="831" cy="137" rx="58" ry="48" fill="url(#glow)"/>
  <path d="M241 190h11m231 0h11M829 126v9" stroke="#d2b47a" stroke-width="3"/>
  <g fill="none" stroke="#7f8660"><rect x="77" y="23" width="865" height="268" stroke-width="2"/><rect x="80" y="26" width="859" height="262" stroke="url(#fence)" stroke-width="6"/></g>
  <g stroke="#a3a277" stroke-width="3">${Array.from({ length: 16 }, (_, i) => `<path d="M${77 + i * 55} 19v10m0 257v11"/>`).join('')}${Array.from({ length: 5 }, (_, i) => `<path d="M74 ${26 + i * 54}h8m853 0h10"/>`).join('')}</g>
  <path d="M521 319l22-29h95l22 29" fill="#505843"/><path d="M535 318l17-25m86 25-13-25m-90 13h100" stroke="#2d3b2c" fill="none"/>
  <path d="M517 282h139v13H517Z" fill="#777e59" stroke="#222e22" stroke-width="2"/><path d="M525 285h122v7H525Z" fill="#333f2e" stroke="#a0a179"/><path d="M534 285l104 7m-104 0 104-7m-94 0v7m20-7v7m20-7v7m20-7v7m20-7v7" stroke="#9a9f75" stroke-width="1"/>
  <path d="M0 323H1120V382H0Z" fill="#292f26"/><path d="M0 326H1120M0 333H1120" stroke="#656c54" stroke-width="2" opacity=".55"/>
  <path d="M0 363H1120" stroke="#747a64" stroke-width="3" stroke-dasharray="36 39" opacity=".45"/>
  <path d="M116 338l-15 10-3 21-18 13m671-47v14l14 11-1 17m253-37 30 5 16 13" stroke="#172319" fill="none" opacity=".7"/>
  <g fill="#202d21" stroke="#677354" opacity=".7"><path d="M434 332h30v5h-30zm522 0h30v5h-30z"/></g>
  <g stroke="#858b5c" stroke-width="3" opacity=".3">${Array.from({ length: 7 }, (_, i) => `<path d="M${110 + i * 135} 307l8 4"/>`).join('')}</g>
  ${smoke ? '<g fill="#bbc0ae" opacity=".36"><ellipse cx="448" cy="183" rx="25" ry="13"/><ellipse cx="435" cy="161" rx="28" ry="18"/><ellipse cx="421" cy="139" rx="33" ry="23"/><ellipse cx="407" cy="112" rx="36" ry="25"/></g>' : ''}
  ${object}
  <rect width="1120" height="382" fill="#101710" opacity=".09"/>
  </svg>
  <span class="scene-badge recording"><i></i> RECORDED / OPTICAL</span>
  <span class="scene-badge scene-time">${frame.date} / ${frame.time}</span>
  <span class="map-label garage">Garage</span><span class="map-label courtyard">Courtyard</span><span class="map-label gate">Main gate</span>
  ${person ? '<span class="detection person-tag">PERSON 01</span>' : ''}
  ${truck ? `<span class="detection truck-tag" style="left:${x / 11.2}%;top:${(y + 22) / 3.82}%">FORD F150</span>` : ''}
  ${smoke ? '<span class="detection smoke-tag">POSSIBLE SMOKE</span>' : ''}
  </div>`;
}
