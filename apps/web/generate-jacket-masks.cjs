const sharp = require("sharp");
const fs = require("node:fs");
const path = require("node:path");
const folder = path.join(__dirname, "src/modelos");

// Rebuild the fabric masks after changing the original jacket outlines.
async function generate(name) {
  const { data: alpha, info: { width, height } } = await sharp(path.join(folder, name))
    .ensureAlpha().extractChannel(3).raw().toBuffer({ resolveWithObject: true });
  const size = width * height;
  const mask = Buffer.alloc(size, 255);
  const queue = new Int32Array(size);
  let end = 0;
  function visit(i) {
    if (mask[i] && alpha[i] < 64) {
      mask[i] = 0;
      queue[end++] = i;
    }
  }
  // Remove the connected exterior, leaving seams and pockets inside the fabric.
  visit(0);
  for (let j = 0; j < end; j++) {
    const i = queue[j];
    if (i % width) visit(i - 1);
    if (i % width < width - 1) visit(i + 1);
    if (i >= width) visit(i - width);
    if (i < size - width) visit(i + width);
  }
  if (end < size * .25 || end > size * .65) throw Error("Revisar contorno " + name);
  await sharp({create:{width,height,channels:3,background:"white"}})
    .joinChannel(mask, {raw:{width,height,channels:1}})
    .png({palette:true}).toFile(path.join(folder,"tela",name.replace(".svg",".png")));
}
(async () => {
  fs.mkdirSync(path.join(folder,"tela"), {recursive:true});
  for (const name of fs.readdirSync(folder).filter(n=>/^13.*\.svg$/.test(n))) await generate(name);
})();
