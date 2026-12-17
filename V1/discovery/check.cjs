const fs=require('node:fs')
const {proposal}=require('./experiments.cjs')
const data=JSON.parse(fs.readFileSync(process.argv[2],'utf8').replace(/^\uFEFF/,''))
console.log(proposal(data).id)
