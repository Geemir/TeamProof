import { picture } from './studio-render.js'
import { personalized } from '/src/studio.js'

const ns = 'http://www.w3.org/2000/svg'
const serialize = node => new XMLSerializer().serializeToString(node)
function svg(tag, attributes = {}) {
  const node = document.createElementNS(ns, tag)
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value)
  return node
}

// Preserve the actual Edge-shaped glyphs without shipping a system font.
// Artwork, transforms, patterns and clips stay vector; glyph runs are transparent PNGs.
async function fixGlyphs(text) {
  if (!text.textContent.trim()) { text.remove(); return }
  const box = text.getBBox()
  const padding = Math.ceil(Number(text.getAttribute('font-size')) / 2) + 2
  const x = Math.floor(box.x) - padding, y = Math.floor(box.y) - padding
  const width = Math.ceil(box.width) + 2 * padding + 2, height = Math.ceil(box.height) + 2 * padding + 2
  const scale = Math.min(4, 8192 / width, 8192 / height)
  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(width * scale)
  canvas.height = Math.ceil(height * scale)
  const run = svg('svg', { width: canvas.width, height: canvas.height, viewBox: [x,y,width,height].join(' '), preserveAspectRatio: 'none' })
  run.append(text.cloneNode(true))
  const image = new Image()
  image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(serialize(run))
  await image.decode()
  canvas.getContext('2d').drawImage(image, 0, 0)
  text.replaceWith(svg('image', { x, y, width, height, preserveAspectRatio: 'none', href: canvas.toDataURL('image/png') }))
}

function label(sheet, value, x, y, size, fill = '#17273b') {
  const text = svg('text', { x, y, fill, 'font-size': size, 'font-family': 'Microsoft YaHei, sans-serif' })
  text.textContent = value
  sheet.append(text)
  const available = 1425 - x
  if (text.getComputedTextLength() > available) {
    text.setAttribute('textLength', available)
    text.setAttribute('lengthAdjust', 'spacingAndGlyphs')
  }
}

export async function prepareSheets({ projectId, version, design, bindings, members }) {
  document.title = projectId + ' ' + version
  const style = document.createElement('style')
  style.textContent = '@page{size:297mm 210mm;margin:0}*{box-sizing:border-box}body{margin:0}body>svg{display:block;width:297mm;height:210mm;break-after:page}body>svg:last-child{break-after:auto}'
  document.head.append(style)
  const combined = svg('svg', { width: 1485, height: 1050 * members.length, viewBox: '0 0 1485 ' + 1050 * members.length })
  for (const [index, member] of members.entries()) {
    const sheet = svg('svg', { viewBox: '0 0 1485 1050', width: 1485, height: 1050 })
    document.body.append(sheet)
    sheet.append(svg('rect', { width: 1485, height: 1050, fill: 'white' }))
    label(sheet, projectId + ' · ' + version + '　团服四视图', 48, 40, 24)
    label(sheet, member.nickname + ' / ' + member.number + '　' + member.size + ' 码　' + member.quantity + ' 件', 760, 40, 24)
    sheet.append(svg('path', { d: 'M48 58H1437', stroke: '#abbac2' }))
    const noticeText = '报价／打样校对用，量产前须由印制店确认'
    const notice = svg('g', { role: 'img', 'aria-label': noticeText })
    sheet.append(notice)
    label(notice, noticeText, 48, 84, 19)
    const garment = personalized(design, { printedNickname: member.nickname, printedNumber: member.number }, bindings)
    for (const [i, [side, name]] of Object.entries({ front:'正面', back:'背面', left:'左袖', right:'右袖' }).entries()) {
      const x = 135 + (i % 2) * 740, y = 95 + Math.floor(i / 2) * 477
      label(sheet, name, x - 62, y + 20, 20)
      const view = svg('svg', { 'data-view': side, x, y, width: 480, height: 440, viewBox: '0 0 600 550' })
      view.innerHTML = picture(side, garment, 'p' + index + '-' + side + '-')
      sheet.append(view)
    }
    await document.fonts.ready
    for (const text of sheet.querySelectorAll('text')) await fixGlyphs(text)
    const copy = sheet.cloneNode(true)
    copy.setAttribute('y', index * 1050)
    combined.append(copy)
  }
  // Wait for all embedded images (including the imported artwork) before printing.
  for (const src of new Set(Array.from(combined.querySelectorAll('image'), image => image.getAttribute('href')))) {
    const image = new Image()
    image.src = src
    await image.decode()
  }
  return serialize(combined)
}
