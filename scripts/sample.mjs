import { writeFile } from 'node:fs/promises'
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'

const pdf = await PDFDocument.create()
pdf.setTitle('Field Notes')
pdf.setAuthor('Paperfold')
pdf.setSubject('Original sample released under CC0')
const serif = await pdf.embedFont(StandardFonts.TimesRoman)
const sans = await pdf.embedFont(StandardFonts.Helvetica)
const ink = rgb(.13,.16,.12)
const cream = rgb(.97,.95,.88)
const soft = rgb(.42,.45,.34)
const topics = [
  ['The trailhead', 'Every trail begins with a small change of attention.', 'Give yourself a moment before you set out. Listen for the first sound that carries beyond your footsteps. Notice which way the air moves.\n\nThe route can be familiar and still feel different each time. A puddle, a dropped feather or a fresh shadow makes its own map.'],
  ['Along the water', 'Follow the shape of a stream at walking pace.', 'Watch where the water speeds up, and where it slows enough to hold a reflection. The edge is full of small changes.\n\nSit for a few minutes if you can. What looked like a single surface will begin to separate into ripples, shadows and little travelling lights.'],
  ['Under the canopy', 'Look up before you look ahead.', 'The branches make a patchwork of light. Thin leaves turn gold above the trail while the trunks keep the cool of the morning.\n\nGive one tree the time you would normally spend looking over a whole hillside. Notice something you could draw from memory.'],
  ['The way back', 'Let the last stretch be slower than the first.', 'Return by the same path and see which landmarks look different from this direction. Pause where you paused before.\n\nWrite down one detail you want to remember. It can be as small as the sound of a stone settling underfoot.'],
]
function text(page, value, x, y, size, font = sans, color = ink) {
  page.drawText(value, { x, y, size, font, color, maxWidth: 330, lineHeight: size * 1.55 })
}
function landscape(page, bottom, height) {
  const colors = [rgb(.72,.76,.61),rgb(.56,.64,.45),rgb(.39,.49,.35),rgb(.26,.36,.27)]
  page.drawCircle({ x: 295, y: bottom + height*.72, size: 27, color: rgb(.87,.69,.40) })
  const ridges = [
    [80,104,96,147,122,157,118,136,101],
    [60,95,74,82,104,89,121,109,89],
    [46,70,62,91,77,65,80,64,57],
    [27,44,46,64,55,38,49,43,34],
  ]
  ridges.forEach((ridge, index) => {
    const points = ridge.map((y, i) => `${i*52.5} ${-y*height/160}`)
    page.drawSvgPath('M 0 0 L ' + points.join(' L ') + ' L 420 0 Z', { x: 0, y: bottom, color: colors[index] })
  })
}
const cover = pdf.addPage([420, 600])
cover.drawRectangle({ x: 0, y: 0, width: 420, height: 600, color: cream })
text(cover, 'P A P E R F O L D   E D I T I O N S', 42, 540, 9, sans, soft)
text(cover, 'Field Notes', 40, 445, 62, serif)
text(cover, 'Small observations from the trail', 44, 404, 13, sans, soft)
landscape(cover, 0, 302)
topics.forEach(([title, lead, copy], index) => {
  const page = pdf.addPage([420, 600])
  page.drawRectangle({ x: 0, y: 0, width: 420, height: 600, color: cream })
  text(page, 'F I E L D   N O T E S', 44, 548, 9, sans, soft)
  text(page, title, 42, 474, 38, serif)
  text(page, lead, 44, 433, 16, serif, soft)
  text(page, copy, 44, 376, 13, sans)
  landscape(page, 44, 104)
  text(page, String(index + 2), 202, 23, 10)
})
await writeFile('public/field-notes.pdf', await pdf.save())
