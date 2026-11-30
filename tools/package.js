#!/usr/bin/env node
'use strict';
const fs=require('node:fs'),path=require('node:path'),{createHash}=require('node:crypto');
const root=path.join(__dirname,'..'),dest=path.resolve(process.env.OUTPUT_DIR||path.join(root,'artifacts/gargantua'));
fs.mkdirSync(dest,{recursive:true});
const files={};for(const file of ['index.html','stars.js','stars-hyg.js','legacy/index.html']){const data=fs.readFileSync(path.join(root,file));fs.mkdirSync(path.dirname(path.join(dest,file)),{recursive:true});fs.writeFileSync(path.join(dest,file),data);files[file]=createHash('sha256').update(data).digest('hex');}
fs.writeFileSync(path.join(dest,'DEMARRER.txt'),'Gargantua\n\nDans ce dossier : python3 -m http.server 4173 --bind 127.0.0.1\nPuis ouvrir http://127.0.0.1:4173/\n\nWebGPU requis. Sans WebGPU : redirection automatique vers legacy/ (V1 figée). HDR expérimental.\nCatalogue V2 : extrait adapté de HYG v4.0, David Nash / AstroNexus. Données sous CC BY-SA 4.0 (https://creativecommons.org/licenses/by-sa/4.0/). Provenance et adaptations dans stars-hyg.js.\nPhysique approximative ; cas Kerr extrêmes incomplets.\nPause : bouton en haut à gauche. Options : bouton en haut à droite.\nExposition initiale : -4 EV. H affiche les mesures de rendu, ? affiche les raccourcis.\n');
fs.writeFileSync(path.join(dest,'manifest.json'),JSON.stringify({version:'2.1.0',files},null,2)+'\n');
console.log(JSON.stringify({directory:dest,files}));
