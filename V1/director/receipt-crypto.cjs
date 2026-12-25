'use strict'
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const crypto=require('node:crypto'),z=require('node:zlib')
const {digest}=require('../organization/validation.cjs')
const publicFile=path.join(__dirname,'receipt-public.pem')
const privateFile=path.join(__dirname,'work','receipt-private.pem')

// Run this only on the local research machine. Do not silently rotate a key
// or replace a missing half of a pair needed to read prior history.
function initialize(pub=publicFile,priv=privateFile){
 if(fs.existsSync(pub)||fs.existsSync(priv)){
  assert(fs.existsSync(pub)&&fs.existsSync(priv),'Incomplete receipt key pair. Restore the missing file from backup.')
  const format={type:'spki',format:'der'}
  assert(crypto.createPublicKey(fs.readFileSync(priv)).export(format).equals(
   crypto.createPublicKey(fs.readFileSync(pub)).export(format)),'Receipt keys do not match')
  return false
 }
 fs.mkdirSync(path.dirname(priv),{recursive:true})
 const pair=crypto.generateKeyPairSync('rsa',{modulusLength:3072,
  publicKeyEncoding:{type:'spki',format:'pem'},privateKeyEncoding:{type:'pkcs8',format:'pem'}})
 fs.writeFileSync(priv,pair.privateKey,{flag:'wx',mode:0o600})
 fs.writeFileSync(pub,pair.publicKey,{flag:'wx'})
 return true
}
const wrap=key=>({key,padding:crypto.constants.RSA_PKCS1_OAEP_PADDING,oaepHash:'sha256'})
const context=(source,index,previous)=>Buffer.from(JSON.stringify(['v1-t-delivery-1',source,index,previous?digest(previous):'root']))
// One fresh AES key per event. Empty and accepted records share the same
// wire format. Pad compressed records in blocks to conceal ordinary sizes.
function seal(event,index,previous,key=fs.readFileSync(publicFile)){
 const secret=crypto.randomBytes(32),nonce=crypto.randomBytes(12)
 const wrapped=crypto.publicEncrypt(wrap(key),secret)
 assert.equal(wrapped.length,384)
 const cipher=crypto.createCipheriv('aes-256-gcm',secret,nonce)
 cipher.setAAD(context(event.source,index,previous))
 const body=z.gzipSync(JSON.stringify(event))
 const frame=Buffer.alloc(4096*Math.ceil((body.length+4)/4096))
 frame.writeUInt32BE(body.length)
 body.copy(frame,4)
 const encrypted=Buffer.concat([cipher.update(frame),cipher.final()])
 return Buffer.concat([wrapped,nonce,cipher.getAuthTag(),encrypted]).toString('base64')
}
function envelope(record){
 assert(typeof record==='string'&&record.length<2*1024*1024)
 const frame=Buffer.from(record,'base64')
 assert(frame.length>412&&(frame.length-412)%4096===0&&frame.toString('base64')===record)
 return frame
}
function unseal(record,source,index,previous,key){
 const frame=envelope(record)
 const secret=crypto.privateDecrypt(wrap(key),frame.subarray(0,384))
 const cipher=crypto.createDecipheriv('aes-256-gcm',secret,frame.subarray(384,396))
 cipher.setAAD(context(source,index,previous))
 cipher.setAuthTag(frame.subarray(396,412))
 const plain=Buffer.concat([cipher.update(frame.subarray(412)),cipher.final()])
 const size=plain.readUInt32BE()
 assert(size>0&&size+4<=plain.length)
 return JSON.parse(z.gunzipSync(plain.subarray(4,4+size),{maxOutputLength:1024*1024}))
}
function readPrivate(){return crypto.createPrivateKey(fs.readFileSync(privateFile))}
if(require.main===module){
 assert(process.argv[2]==='init','Specify init on the local research machine')
 console.log(initialize()?'Created local receipt key pair. Back up the private key offline.':'Existing receipt key pair verified.')
}
module.exports={initialize,seal,unseal,envelope,readPrivate}
