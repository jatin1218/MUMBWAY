import {createCanvas,loadImage} from '@napi-rs/canvas'
import {writeFileSync} from 'node:fs'
import {drawRails} from './motion.js'
const dir='web/films/'
const canvas=createCanvas(1440,320),c=canvas.getContext('2d')
c.translate(0,-160)
drawRails(c,await loadImage(dir+'track.webp'),0)
writeFileSync(dir+'rails.webp',canvas.toBuffer('image/webp',93))
