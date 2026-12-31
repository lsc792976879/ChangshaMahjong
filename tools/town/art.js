// Local icons match the lobby's gold-on-tea palette.
export const porchLight=`<svg viewBox="0 0 100 133" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
<defs><radialGradient id="silk" cy="52%"><stop stop-color="#fff2a4"/><stop offset=".36" stop-color="#ff9f30"/><stop offset=".75" stop-color="#ef3911"/><stop offset="1" stop-color="#8b150c"/></radialGradient>
<linearGradient id="brass"><stop stop-color="#784123"/><stop offset=".3" stop-color="#ffeaa2"/><stop offset=".62" stop-color="#d79832"/><stop offset="1" stop-color="#833413"/></linearGradient></defs>
<path d="M50 0v112" stroke="#863415" stroke-width="3"/><path fill="#dc3813" d="M47 101h6l4 29H43Z"/>
<rect x="8" y="15" width="84" height="72" rx="30" fill="url(#silk)" stroke="#941906"/>
<g fill="none" stroke="#9b160e" stroke-width="1.2" opacity=".65"><path d="M32 16q-28 36 0 70m8-70q-14 36 0 70m10-70v70m10-70q14 36 0 70m8-70q28 36 0 70"/>
<path d="M10 34q40 8 80 0M9 43q41 7 82 0M9 54q41 7 82 0M10 65q40 8 80 0M16 75q34 7 68 0"/></g>
<path d="M20 24Q50 34 80 24M19 75Q50 83 81 75" stroke="#ffd27c" stroke-width="2" fill="none"/>
<path fill="url(#brass)" d="M28 10h44v9H28Zm0 73h44v9H28Zm17 16h10v7H45Z"/>
</svg>`;
const art={
 coin:'<circle cx="24" cy="25" r="20" fill="#b95b13"/><circle cx="24" cy="22" r="19" fill="#ffc637" stroke="#fff1a1" stroke-width="3"/><circle cx="24" cy="22" r="14" fill="#ef931c" stroke="#bc6412" stroke-width="2"/><path fill="#fff1a1" fill-rule="evenodd" d="M24 8a14 14 0 1 0 .1 0M18 16h12v12H18Z"/>',
 rice:'<path d="M11 6q31-2 27 37" stroke="#a26022" stroke-width="3" fill="none"/><path d="M38 44Q38 23 12 26Q24 42 38 44" fill="#7f9b39"/><g stroke="#bd741c" fill="#ffcb49" stroke-width="1.5">'+[[9,10],[17,13],[25,18],[30,25],[37,9],[44,18],[43,30],[26,5]].map(([x,y])=>'<ellipse rx="3.7" ry="6.3" transform="translate('+x+','+y+') rotate(34)"/>').join('')+'</g>',
 fish:'<path d="M14 21 3 13l2 11-2 12 12-8c8 9 23 7 31-4-6-12-24-12-32-3Z" fill="#50a59c" stroke="#215762" stroke-width="2"/><path d="m17 27q14 1 26-1-12 13-26 1" fill="#fff2c3"/><path d="m21 16 5-7 8 7M23 32l5 7 4-7" fill="#ee8734"/><circle cx="36" cy="22" r="2.3" fill="#192f40"/>',
 tea:'<path d="M23 27Q3 28 4 7q22 2 19 20" fill="#87ae40"/><path d="M24 29Q22 6 45 4 45 26 24 29" fill="#47844e"/><path d="M24 31 12 16m12 15 14-18" fill="none" stroke="#d6dd78" stroke-width="2"/><path d="M6 26q0 17 18 17t18-17Z" fill="#48948f" stroke="#2d5b55" stroke-width="2"/><path d="M7 28h34M16 42h16" stroke="#ffe1a4" stroke-width="3"/>',
 pepper:'<path d="M5 41Q23 34 26 14q6-9 15 0Q39 41 5 41" fill="#ec4731" stroke="#a9351b" stroke-width="2"/><path d="M23 17q4-8 10-8l-3-7q7 0 7 8 6 2 6 10l-8-5-2 6-5-6Z" fill="#538236"/><path d="M19 36q9-4 12-14" stroke="#ff9e57" stroke-width="3" fill="none" stroke-linecap="round"/>',
 gift:'<g stroke="#8c321a" stroke-width="2" stroke-linejoin="round"><path fill="#d84b25" d="M6 20h36v23H6Z"/><path fill="#fb7041" d="M3 13h42v11H3Z"/><path fill="#ffdf71" d="M20 14C-1 12 16-9 24 11 31-8 50 12 28 14v29h-8Z"/></g>',
 lantern:'<path d="M24 0v9m0 26v13" stroke="#a6280c" stroke-width="4"/><ellipse cx="24" cy="22" rx="19" ry="16" fill="#c62c14"/><ellipse cx="24" cy="22" rx="13" ry="16" fill="#f45417"/><ellipse cx="24" cy="22" rx="7" ry="15" fill="#ffad26"/><path d="M15 7h18M15 37h18" stroke="#ffc953" stroke-width="4"/>',
 bag:'<path d="M16 13V9a8 6 0 0 1 16 0v4M7 35V21q0-9 9-9h16q9 0 9 9v14q0 8-8 8H15q-8 0-8-8ZM14 41V31q0-4 5-4h10q5 0 5 4v10M14 20h20m-6 0v4"/>',
 friends:'<circle cx="18" cy="16" r="8"/><path d="M3 40q0-13 15-13t15 13M32 9a8 8 0 0 1 0 15m4 5q8 1 9 11"/>',
 history:'<path d="M6 21a18 18 0 1 1 2 13M4 12l2 10 10-3M24 13v12l7 5"/>',
 setup:'<rect x="11" y="5" width="26" height="38" rx="5"/><circle cx="24" cy="24" r="7"/><circle cx="24" cy="24" r="1"/>',
 net:'<path d="M3 20 24 5l21 15M8 21v21h32V21M19 42V28h10v14M10 15V7"/>',
 shop:'<path d="M6 22v19h36V22M8 7h32l5 12q-3 9-11 2-5 7-10 0-6 7-11 0-7 7-10-2ZM17 41V30h11v11"/>',
 gear:'<circle cx="24" cy="24" r="8"/><path d="m19 4 10 0 2 6 5 2 5-1 5 9-5 4v3l4 4-5 8-6-1-4 3-1 4H19l-2-5-5-3-5 1-5-9 4-4v-3l-4-4 5-8 6 2 4-3Z"/>'
};
export const icon=id=>'<svg aria-hidden="true" viewBox="0 0 48 48" '+(['gear','net','setup','history','friends','bag','shop'].includes(id)?'fill="none" stroke="currentColor" stroke-width="3.4" stroke-linejoin="round" stroke-linecap="round"':'')+'>'+art[id]+'</svg>';
