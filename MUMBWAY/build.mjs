import {build} from 'esbuild'
import {readdirSync,readFileSync,writeFileSync,mkdirSync,copyFileSync,existsSync} from 'node:fs'
await build({entryPoints:['app.jsx'],outfile:'web/app.js',bundle:true,minify:true})
