'use strict'
const fs=require('node:fs'),{execFileSync}=require('node:child_process'),{createHash}=require('node:crypto')
process.chdir(__dirname)
const dest='vendor'
fs.mkdirSync(dest,{recursive:true})
const archive=dest+'/wabt.tgz'
if(!fs.existsSync(archive))execFileSync('curl',['-fsSL','--retry','2','--max-time','60','https://registry.npmjs.org/wabt/-/wabt-1.0.37.tgz','-o',archive+'.tmp'],{windowsHide:true}),fs.renameSync(archive+'.tmp',archive)
if(createHash('sha512').update(fs.readFileSync(archive)).digest('base64')!=='2B/TH4ppwtlkUosLtuIimKsTVnqM8aoXxYHnu/WOxiSqa+CGoZXmG+pQyfDQjEKIAc7GqFlJsuCKuK8rIPL1sg==')throw Error('Compiler integrity mismatch')
execFileSync('tar',['-xzf',archive,'-C',dest,'package/index.js','package/LICENSE'],{windowsHide:true})
console.log('Verified WABT 1.0.37')
