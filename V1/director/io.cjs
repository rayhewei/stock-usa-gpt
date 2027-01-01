'use strict'
const fs=require('node:fs'),z=require('node:zlib'),path=require('node:path')
const base=path.resolve(__dirname,'..'),work=path.join(__dirname,'work')
const source=f=>path.join(base,f)
function read(file,fallback){
 if(arguments.length>1&&!fs.existsSync(file))return fallback
 const bytes=fs.readFileSync(file)
 return JSON.parse(file.endsWith('.gz')?z.gunzipSync(bytes):bytes)
}
function save(file,data){
 fs.mkdirSync(path.dirname(file),{recursive:true})
 const tmp=file+'.'+process.pid+'.tmp'
 const bytes=typeof data==='string'?data:JSON.stringify(data)
 fs.writeFileSync(tmp,file.endsWith('.gz')?z.gzipSync(bytes,{level:3}):bytes)
 fs.renameSync(tmp,file)
}
module.exports={source,work,read,save}
