// 来自原单机 Uniform Studio 的衣型、字型与图层渲染，在 v1 文件校验后调用。
const faces = {
  'Varsity slab': 'Georgia,serif',
  Condensed: 'Impact,Haettenschweiler,Arial Narrow,sans-serif',
  'Institutional serif': 'Georgia,Times New Roman,serif',
  Grotesk: 'Arial,Helvetica,sans-serif',
  Mono: 'Consolas,Menlo,monospace',
}
const ink = '#172744',
  cream = '#f3ecdc',
  teal = '#327778'
const esc = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[ch],
  )
const slot = (e, p) =>
  e.color === 'team'
    ? p.colorway === 'gray'
      ? ink
      : cream
    : e.color === 'accent'
      ? p.colorway === 'gray'
        ? teal
        : '#a7d5c9'
      : e.color === 'paper'
        ? p.colorway === 'gray'
          ? '#f4f3eb'
          : '#232e49'
        : e.color
const varsity = {
  N: 'M-36 -36H-14L12 5V-25H6V-36H35V-25H29V25H35V36H12L-13 -5V25H-7V36H-36V25H-30V-25H-36Z',
  Y: 'M-36 -36H-7V-25H-12L0 -6L12 -25H7V-36H36V-25H30L9 6V25H17V36H-17V25H-9V6L-30 -25H-36Z',
  U: 'M-35 -36H-7V-25H-12V16L-7 21H7L12 16V-25H7V-36H35V-25H29V23L16 36H-16L-29 23V-25H-35Z',
  S: 'M-30 -24L-17 -36H18L30 -24V-13H12V-18L7 -22H-8L-13 -17V-10L-7 -6H14L30 7V23L17 36H-18L-31 23V12H-13V18L-8 22H8L13 17V11L7 7H-15L-30 -5Z',
  H: 'M-35 -36H-6V-25H-12V-8H12V-25H6V-36H35V-25H29V25H35V36H6V25H12V8H-12V25H-6V36H-35V25H-29V-25H-35Z',
}
export function markArt(k, col) {
  const s = 'stroke="' + col + '" stroke-linejoin="round" stroke-linecap="round"'
  switch (k) {
    case 'doors':
      return (
        '<g ' +
        s +
        ' fill="none" stroke-width="4"><path d="M-47 19H47M-42 18V-8Q-31-25-20-8V18M-16 18V-17Q0-42 16-17V18M21 18V-8Q32-25 42-8V18"/><path stroke-width="2" d="M7-3v3m26 1v3m-62-4v3"/></g>'
      )
    case 'plate':
      return '<path d="M-48-29H48V17L34 30H-48Z" fill="none" ' + s + ' stroke-width="3.5"/>'
    case 'shield':
      return (
        '<path d="M-44-28Q0-63 44-28V12Q41 29 0 49Q-40 29-44 12Z" fill="none" ' +
        s +
        ' stroke-width="3.6"/>'
      )
    case 'rule':
      return '<path d="M-50 0H50" ' + s + ' stroke-width="2"/>'
    case 'disc':
      return '<circle r="46" fill="' + col + '"/>'
    case 'tag':
      return (
        '<path d="M0-48Q4-49 8-45L40-8Q44-3 42 3L12 45Q6 52 0 46L-39 7Q-45 1-40-6L-8-44Q-4-48 0-48Z" fill="' +
        col +
        '"/><circle cx="0" cy="-33" r="3.6" fill="#e7e9e5"/><path d="M-13 29L0 42L11 30" fill="none" stroke="#f6f5ee" stroke-width="1.7"/>'
      )
    case 'keys':
      return (
        '<g ' +
        s +
        ' fill="none"><ellipse cx="3" cy="-25" rx="28" ry="18" stroke-width="3.8"/><ellipse cx="3" cy="-26" rx="24" ry="15" stroke-width=".9"/><g transform="rotate(24 -13 -12)"><path fill="' +
        col +
        '" fill-rule="evenodd" d="M-13-19a11 11 0 1 0 0 22a11 11 0 1 0 0-22Zm0 4a5 5 0 1 1 0 10a5 5 0 1 1 0-10ZM-17 1h8v44l-4 5-7-5v-7h5v-5h-5v-8h3Z"/><path d="M-12 8v33" stroke="#e0e7de" stroke-width="1"/></g><g transform="rotate(-24 23 -12)"><path fill="' +
        col +
        '" fill-rule="evenodd" d="M23-20a11 11 0 1 0 0 22a11 11 0 1 0 0-22Zm0 4a5 5 0 1 1 0 10a5 5 0 1 1 0-10ZM19 0h8v40l-5 7-6-6v-7h4v-6h-5v-6h4Z"/><path d="M24 8v29" stroke="#e0e7de" stroke-width="1"/></g></g>'
      )
  }
}
export function artwork(e, p, interactive = false) {
  let body = ''
  const color = slot(e, p),
    t = e.kind === 'text'
  if (t && e.font === 'Varsity slab' && e.bold && Object.hasOwn(varsity, e.text)) {
    body =
      '<path d="' +
      varsity[e.text] +
      '" transform="scale(' +
      e.size / 72 +
      ') skewX(' +
      (e.italic ? -12 : 0) +
      ')" fill="' +
      color +
      '"/>'
  } else if (t) {
    body =
      '<text y="' +
      e.size * 0.34 +
      '" text-anchor="middle" font-family="' +
      faces[e.font] +
      '" font-size="' +
      e.size +
      '" font-weight="' +
      (e.bold ? 800 : 400) +
      '" font-style="' +
      (e.italic ? 'italic' : 'normal') +
      '" letter-spacing="' +
      e.track +
      '" fill="' +
      color +
      '" xml:space="preserve">' +
      esc(e.text) +
      '</text>'
  } else if (e.kind === 'mark')
    body = '<g transform="scale(' + e.size / 100 + ')">' + markArt(e.mark, color) + '</g>'
  else
    body =
      '<image href="' +
      esc(e.src) +
      '" x="' +
      -e.size / 2 +
      '" y="' +
      -e.size / e.ratio / 2 +
      '" width="' +
      e.size +
      '" height="' +
      e.size / e.ratio +
      '"/>'
  return (
    '<g ' +
    (interactive ? 'data-id="' + esc(e.id) + '" ' : '') +
    'transform="translate(' +
    e.x +
    ' ' +
    e.y +
    ') rotate(' +
    e.angle +
    ')">' +
    body +
    '</g>'
  )
}

function garment(view, p, prefix) {
  const dark = p.colorway === 'indigo',
    base = dark ? '#303a56' : '#d9dbdc',
    side = dark ? '#29324b' : '#cdd0d1',
    edge = dark ? '#19243b' : '#8e969b',
    seam = dark ? '#60708c' : '#a6adaf',
    light = dark ? '#3b4661' : '#e3e5e4',
    rib = dark ? '#273249' : '#c4c8ca'
  const id = (k) => prefix + k,
    defs =
      '<defs><pattern id="' +
      id('rib') +
      '" patternUnits="userSpaceOnUse" width="4" height="4"><rect width="4" height="4" fill="' +
      rib +
      '"/><path d="M1 0v4" stroke="' +
      seam +
      '" stroke-width=".6"/></pattern><pattern id="' +
      id('fleece') +
      '" width="11" height="9" patternUnits="userSpaceOnUse"><path d="M1 2l2 .15m4 4l2 .1m-8 2h1" stroke="' +
      edge +
      '" opacity=".17" stroke-width=".55"/></pattern></defs>'
  const stitch = 'fill="none" stroke="' + seam + '" stroke-width="1.1"',
    ribFill = 'url(#' + id('rib') + ')'
  if (view === 'left' || view === 'right') {
    const sideBody =
      'M254 77Q234 88 220 119Q209 160 215 220L206 456Q206 482 220 492Q273 505 352 488L362 465Q362 402 360 322L376 184Q377 130 350 105L333 87L325 60L263 55Z'
    const sleeve =
      'M282 94Q259 110 251 150Q244 189 244 235L238 369Q235 421 239 451L293 458Q304 426 313 376L333 250Q341 208 339 163Q334 115 318 102'
    const flip = view === 'right' ? 'translate(600 0) scale(-1 1)' : ''
    return (
      defs +
      '<g transform="' +
      flip +
      '" stroke-linejoin="round"><path d="' +
      sideBody +
      '" fill="' +
      base +
      '" stroke="' +
      edge +
      '" stroke-width="1.8"/><path d="' +
      sideBody +
      '" fill="url(#' +
      id('fleece') +
      ')"/><path d="M209 462Q280 477 360 458L354 487Q289 505 220 492Z" fill="' +
      ribFill +
      '" stroke="' +
      edge +
      '"/><path d="' +
      sleeve +
      '" fill="' +
      side +
      '" stroke="' +
      edge +
      '" stroke-width="1.8"/><path d="' +
      sleeve +
      '" fill="url(#' +
      id('fleece') +
      ')"/><path d="M239 451L293 458L287 487Q269 490 238 481Z" fill="' +
      ribFill +
      '" stroke="' +
      edge +
      '"/><path d="M252 78Q272 99 332 87L326 56Q292 60 263 54Z" fill="' +
      light +
      '" stroke="' +
      edge +
      '"/><path d="M255 81Q281 100 328 90M252 154Q250 109 278 95M239 447l55 7M327 253q-6 11-15 17M245 402q9 14 20 19" ' +
      stitch +
      '/></g>'
    )
  }
  const sleevePath =
    'M182 90Q145 92 124 124Q102 170 86 247L53 417Q46 447 60 458L116 470Q134 452 142 405L174 278L194 168Z'
  const torso =
    'M251 76Q224 86 180 92Q165 114 157 151Q145 177 149 202Q153 232 155 274L151 437Q148 463 157 478Q209 497 300 497Q388 497 443 478Q451 463 449 437L445 274Q446 236 451 202Q455 175 443 151Q436 115 420 92Q379 86 349 76Z'
  const sleeve =
    '<path d="' +
    sleevePath +
    '" fill="' +
    side +
    '" stroke="' +
    edge +
    '" stroke-width="1.8"/><path d="' +
    sleevePath +
    '" fill="url(#' +
    id('fleece') +
    ')"/><path d="M60 454Q85 464 117 467L109 494Q82 495 53 480Z" fill="' +
    ribFill +
    '" stroke="' +
    edge +
    '"/><path d="M65 428q13 18 33 23m44-168q-4 13-13 21" ' +
    stitch +
    '/>'
  const collar =
    'M247 77L254 39Q299 26 346 39L353 77C336 ' +
    (view === 'front' ? '100 316 105 300 105Q277 103 247 77Z' : '89 272 90 247 77Z')
  return (
    defs +
    '<g stroke-linejoin="round">' +
    sleeve +
    '<g transform="translate(600 0) scale(-1 1)">' +
    sleeve +
    '</g><path d="' +
    torso +
    '" fill="' +
    base +
    '" stroke="' +
    edge +
    '" stroke-width="1.8"/><path d="' +
    torso +
    '" fill="url(#' +
    id('fleece') +
    ')"/><path d="M155 468Q302 485 445 468L440 498Q301 516 160 499Z" fill="' +
    ribFill +
    '" stroke="' +
    edge +
    '"/><path d="M177 99Q151 155 153 196M423 99Q447 151 447 196M159 443q11 13 24 17M441 444q-13 11-22 12" ' +
    stitch +
    '/></g><path d="' +
    collar +
    '" fill="' +
    light +
    '" stroke="' +
    edge +
    '" stroke-width="1.6"/><path d="M257 43Q299 33 342 43" ' +
    stitch +
    '/>' +
    (view === 'front'
      ? '<path d="M296 39h8v150q-4 5-8 0Z" fill="' +
        rib +
        '" stroke="' +
        edge +
        '" stroke-width=".8"/><path d="M300 40v148" stroke="' +
        edge +
        '" stroke-width="2.4" stroke-dasharray="1.1 1.3"/><rect x="297.5" y="48" width="5" height="15" rx="1.7" fill="' +
        edge +
        '" stroke="' +
        light +
        '" stroke-width=".7"/>'
      : '')
  )
}
function sleevePreview(p, prefix, edit) {
  return ['right', 'left']
    .map((v, i) => {
      const trans = i
        ? 'translate(472 211) rotate(-6) scale(.62) translate(-295 -213)'
        : 'translate(128 211) rotate(6) scale(.62) translate(-305 -213)'
      const clip = prefix + 'arm' + v,
        outline = i
          ? 'M423 92Q474 93 493 163L548 418L540 470L480 470L428 274Z'
          : 'M177 92Q126 93 107 163L52 418L60 470L120 470L172 274Z'
      return (
        '<defs><clipPath id="' +
        clip +
        '"><path d="' +
        outline +
        '"/></clipPath></defs><g clip-path="url(#' +
        clip +
        ')" ' +
        (edit ? 'data-side="' + v + '" style="cursor:pointer"' : '') +
        '><g transform="' +
        trans +
        '">' +
        p.views[v].map((e) => artwork(e, p)).join('') +
        '</g></g>'
      )
    })
    .join('')
}
export function picture(v, p, prefix, edit = false) {
  return (
    garment(v, p, prefix) +
    (v === 'front' ? sleevePreview(p, prefix, edit) : '') +
    p.views[v].map((e) => artwork(e, p, edit)).join('')
  )
}
