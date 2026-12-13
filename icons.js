// Icônes et flamme reprises telles quelles de la version précédente.
function svgIcon(name, size){
  const s = size || 16;
  const open = `<svg class="ico" viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true">`;
  const P = {
    sun:    '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M19.1 4.9l-1.4 1.4M6.3 17.7l-1.4 1.4"/>',
    book:   '<path d="M4 4.5A1.5 1.5 0 015.5 3H19v18H5.5A1.5 1.5 0 014 19.5z"/><path d="M8 3v18"/>',
    map:    '<path d="M9 4L3.5 6.2v13.3L9 17.3l6 2.2 5.5-2.2V4L15 6.2z"/><path d="M9 4v13.3M15 6.2V19.5"/>',
    theory: '<path d="M4 5.5A2.5 2.5 0 016.5 3H20v15H6.5A2.5 2.5 0 004 20.5z"/><path d="M8 7.5h8M8 11h5"/>',
    cal:    '<rect x="3.5" y="5" width="17" height="15.5" rx="2"/><path d="M3.5 9.5h17M8 3v4M16 3v4"/>',
    flame:  '<path d="M12 2.5s5.5 4.2 5.5 9.2a5.5 5.5 0 11-11 0c0-1.7.7-3.2 1.6-4.4.4 1.2 1.2 2 2.2 2.2C10.8 7 12 4.6 12 2.5z"/>',
    bolt:   '<path d="M13.5 2.5L4.5 13.8h6L10 21.5l9.5-11.6h-6.4z"/>',
    refresh:'<path d="M20.5 12a8.5 8.5 0 01-14.6 5.9M3.5 12a8.5 8.5 0 0114.6-5.9"/><path d="M18.1 2.4v3.7h-3.7M5.9 21.6v-3.7h3.7"/>',
    snow:   '<path d="M12.0 20.8L12.0 3.2M19.6 16.4L4.4 7.6M19.6 7.6L4.4 16.4M12.0 6.5L10.3 5.1M12.0 6.5L13.7 5.1M7.3 9.3L5.2 10.0M7.3 9.3L6.9 7.1M7.3 14.7L6.9 16.9M7.3 14.7L5.2 14.0M12.0 17.5L13.7 18.9M12.0 17.5L10.3 18.9M16.7 14.7L18.8 14.0M16.7 14.7L17.1 16.9M16.7 9.3L17.1 7.1M16.7 9.3L18.8 10.0"/>',
    pencil: '<path d="M4 20.2l4.6-1.1L20 7.7a2 2 0 000-2.8l-1.4-1.4a2 2 0 00-2.8 0L4.4 14.9z"/><path d="M14.5 5.5l4 4"/>',
    target: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r="1"/>',
    note:   '<path d="M5 3.5h9.5L19 8v12.5H5z"/><path d="M14 3.5V8h5M8.5 12.5h7M8.5 16h4.5"/>',
    hourglass:'<path d="M7 3h10M7 21h10"/><path d="M8 3v3.5c0 2 4 3.3 4 5.5s-4 3.5-4 5.5V21M16 3v3.5c0 2-4 3.3-4 5.5s4 3.5 4 5.5V21"/>',
    swords: '<path d="M4 4l9.5 9.5M20 4l-9.5 9.5"/><path d="M14 15.5l4.5 4.5M10 15.5L5.5 20"/><path d="M3 3.5V6h2.5M21 3.5V6h-2.5"/>',
    medal:  '<circle cx="12" cy="14.5" r="5.5"/><path d="M8.5 9.3L6 2.5h12l-2.5 6.8"/><path d="M12 12.3l.9 1.9 2 .3-1.5 1.4.4 2-1.8-1-1.8 1 .4-2-1.5-1.4 2-.3z"/>',
    lock:   '<rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8 10.5V7a4 4 0 018 0v3.5"/>',
    chart:  '<path d="M4 20V4"/><path d="M4 20h16"/><path d="M8 16.5v-4M12.5 16.5V8M17 16.5v-6.5"/>',
    check:  '<path d="M4.5 12.5l5 5L19.5 6.5"/>',
    play:   '<path d="M7 4.5l12 7.5-12 7.5z" fill="currentColor" stroke="none"/>',
    close:  '<path d="M5.5 5.5l13 13M18.5 5.5l-13 13"/>',
    down:   '<path d="M12 4v14M6 12.5l6 6 6-6"/>',
    up:     '<path d="M12 20V6M6 11.5l6-6 6 6"/>',
    warn:   '<path d="M12 3.5L1.8 20.5h20.4z"/><path d="M12 9.5v5M12 17.6v.1"/>',
    bright: '<circle cx="12" cy="12" r="3.5"/><path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M18.4 5.6l-1.8 1.8M7.4 16.6l-1.8 1.8"/>',
    party:  '<path d="M3 21l5.5-13L16 15.5z"/><path d="M14 3.5v2M18.5 6l1.5-1M17.5 11h2.5"/>',
    face_easy: '<circle cx="12" cy="12" r="8.5"/><path d="M8.5 14.5c1 1.2 2.2 1.8 3.5 1.8s2.5-.6 3.5-1.8"/><path d="M9 9.5v.1M15 9.5v.1"/>',
    face_ok:   '<circle cx="12" cy="12" r="8.5"/><path d="M8.5 15h7"/><path d="M9 9.5v.1M15 9.5v.1"/>',
    face_hard: '<circle cx="12" cy="12" r="8.5"/><path d="M8.5 16c1-1.2 2.2-1.8 3.5-1.8s2.5.6 3.5 1.8"/><path d="M8.5 8.6l2 1.2M15.5 8.6l-2 1.2"/>',
    body:   '<circle cx="12" cy="4.5" r="2"/><path d="M12 7v7M12 14l-3 6M12 14l3 6M6.5 9.5L12 8l5.5 1.5"/>',
    bone:   '<path d="M6.5 17.5l11-11"/><path d="M4.2 15.2a2.4 2.4 0 113.4 3.4 2.4 2.4 0 11-3.4-3.4zM16.4 3a2.4 2.4 0 113.4 3.4A2.4 2.4 0 1116.4 3z"/>',
    hand:   '<path d="M9 11V5.5a1.5 1.5 0 013 0V11M12 11V4.5a1.5 1.5 0 013 0V11M15 11V6.5a1.5 1.5 0 013 0V15a6 6 0 01-6 6h-1a6 6 0 01-6-6v-3.5a1.5 1.5 0 013 0V13"/>',
    scene:  '<rect x="3" y="4.5" width="18" height="15" rx="2"/><path d="M3 15.5l4.5-4 3.5 3 4-4.5L21 15"/><circle cx="8.5" cy="9" r="1.4"/>',
    crown:  '<path d="M3 7.5l3.5 3L12 4l5.5 6.5L21 7.5 19 19H5z"/>',
    sprout: '<path d="M12 20.5V11"/><path d="M12 12.5C12 9 9.5 6.5 5.5 6.5c0 3.5 2.5 6 6.5 6zM12 11c0-3.2 2.3-5.5 6-5.5 0 3.2-2.3 5.5-6 5.5z"/>',
    ten:    '<path d="M6.5 8.5L9 7v10"/><rect x="13" y="7" width="5.5" height="10" rx="2.7"/>',
    trophy: '<path d="M7.5 3.5h9v5a4.5 4.5 0 01-9 0z"/><path d="M7.5 5.5H5A2.5 2.5 0 007.6 9M16.5 5.5H19A2.5 2.5 0 0116.4 9"/><path d="M12 13v3.5M8.5 20.5h7l-.7-4h-5.6z"/>',
    pen:    '<path d="M4 20l3.5-.8L19 7.7a2 2 0 000-2.8l-1.4-1.4a2 2 0 00-2.8 0L3.3 14.9z"/>',
    shuffle:'<path d="M3 7h3.5l3 5M21 7h-4l-7 10H3"/><path d="M21 17h-4"/><path d="M18.5 4.5L21 7l-2.5 2.5M18.5 14.5L21 17l-2.5 2.5"/>',
    list:   '<path d="M4 6.5h.01M4 12h.01M4 17.5h.01"/><path d="M9 6.5h11M9 12h11M9 17.5h11"/>',
    muscle: '<path d="M4 15.5c0-3 1.5-5 4-5 2 0 3 1 4.5 1s2-1 3.5-1c2.5 0 4 2 4 5s-2 5-5 5H9c-3 0-5-2-5-5z"/><path d="M8 10.5V6a2.5 2.5 0 015 0"/>',
  };
  return open + (P[name] || '') + '</svg>';
}


function flameSvg(size, dim){
  const s = size || 22;
  if(dim){
    return `<svg class="ico flame-ico dim" viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true">
      <path d="M12 2.6c0 2.2-1.3 4.6-2.9 5.6-.9-.3-1.6-1-2-2.2A7.6 7.6 0 006.4 11.8a5.6 5.6 0 1011.2 0c0-5-5.6-9.2-5.6-9.2z"/></svg>`;
  }
  return `<svg class="ico flame-ico" viewBox="0 0 24 24" width="${s}" height="${s}" aria-hidden="true">
    <g class="flame-outer">
      <path d="M12 2.2c.4 2.6-1.1 5.1-2.8 6.3-.9-.4-1.6-1.2-2-2.5A7.9 7.9 0 006 12.1a6 6 0 1012 0c0-5.4-6-9.9-6-9.9z" fill="url(#flameGrad)"/>
    </g>
    <g class="flame-core">
      <path d="M12 10.4c.9 1 1.6 2.1 1.6 3.4a1.6 1.6 0 01-3.2 0c0-.7.3-1.3.8-1.9.3-.4.6-.9.8-1.5z" fill="url(#flameCore)"/>
    </g>
  </svg>`;
}
