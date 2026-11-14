#!/usr/bin/env node
'use strict';
const fs=require('node:fs'),path=require('node:path'),{createHash}=require('node:crypto');
const root=path.join(__dirname,'..'),dest=path.resolve(process.env.OUTPUT_DIR||path.join(root,'artifacts/gargantua-v1'));
fs.mkdirSync(dest,{recursive:true});
const files={};for(const file of ['index.html','stars.js','milkyway.js']){const data=fs.readFileSync(path.join(root,file));fs.writeFileSync(path.join(dest,file),data);files[file]=createHash('sha256').update(data).digest('hex');}
fs.writeFileSync(path.join(dest,'DEMARRER.txt'),'Gargantua V1\n\nDans ce dossier : python3 -m http.server 4173 --bind 127.0.0.1\nPuis ouvrir http://127.0.0.1:4173/\n\nWebGL2 : moteur de la V1. WebGPU et HDR : expérimentaux.\nPhysique approximative ; cas Kerr extrêmes incomplets.\nPause : bouton en haut à gauche. Options : bouton en haut à droite.\nExposition : essayer -4 EV si le disque paraît trop blanc.\n');
fs.writeFileSync(path.join(dest,'manifest.json'),JSON.stringify({version:'1.0.0',files},null,2)+'\n');
console.log(JSON.stringify({directory:dest,files}));
