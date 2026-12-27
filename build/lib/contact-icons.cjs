'use strict';
const {default:ICONS}=require('./icons.mjs');
const {esc,safeUrl}=require('./html.cjs');
// Contacts JSON supports inline vector artwork without executing embedded SVG script,
// loading an outside resource, or treating user data as unrestricted HTML.
const tags=new Set(['svg','g','path','circle','ellipse','rect','line','polyline','polygon']);
const paint=/^(?:none|currentColor|#[\da-f]{3,8}|[a-z]{1,20})$/i,numeric=/^[-+\d.eE,\s%]+$/,geometry=/^[MmZzLlHhVvCcSsQqTtAa\d.,+\-\seE]+$/;
function attribute(tag,name,value){
 if(name==='xmlns')return tag==='svg'&&value==='http://www.w3.org/2000/svg';
 if(name==='role')return tag==='svg'&&value==='img';
 if(name==='d')return tag==='path'&&geometry.test(value);
 if(name==='fill'||name==='stroke')return paint.test(value);
 if(name==='stroke-linecap')return ['butt','round','square'].includes(value);
 if(name==='stroke-linejoin')return ['miter','round','bevel'].includes(value);
 if(name==='fill-rule'||name==='clip-rule')return ['nonzero','evenodd'].includes(value);
 if(name==='transform')return /^(?:\s*(?:matrix|translate|scale|rotate|skewX|skewY)\(\s*[-+\d.eE,\s]+\)\s*)+$/.test(value);
 return /^(?:viewBox|width|height|x|y|x1|y1|x2|y2|cx|cy|r|rx|ry|points|stroke-width|stroke-dasharray|stroke-dashoffset|opacity|fill-opacity|stroke-opacity)$/.test(name)&&numeric.test(value);
}
function safeInlineIcon(icon){
 if(typeof icon!=='string'||icon.length>20_000)return '';
 // Titles are redundant here: each decoration already has a visible contact label.
 const s=icon.trim().replace(/<title>[^<]*<\/title>/g,'');
 const token=/<(\/?)([a-zA-Z]+)([^<>]*?)>/gy,attrs=/\s+([A-Za-z][A-Za-z\d-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/gy;
 let i=0,html='',stack=[];
 while(i<s.length){
  const gap=s.slice(i).match(/^\s+/);if(gap)i+=gap[0].length;if(i===s.length)break;
  token.lastIndex=i;const match=token.exec(s);if(!match)return '';i=token.lastIndex;
  const [,closing,tag,raw]=match;if(!tags.has(tag))return '';
  if(closing){if(raw.trim()||stack.pop()!==tag)return '';html+='</'+tag+'>';if(!stack.length&&s.slice(i).trim())return '';continue;}
  if(!stack.length&&tag!=='svg')return '';if(stack.length&&tag==='svg')return '';
  let a=0,attrHtml='',seen=new Set();const self=/\/\s*$/.test(raw),rest=raw.replace(/\/\s*$/,'');
  if(tag==='svg'&&self)return '';
  while(a<rest.length){
   if(!rest.slice(a).trim())break;
   attrs.lastIndex=a;const m=attrs.exec(rest);if(!m)return '';a=attrs.lastIndex;
   const name=m[1],v=m[2]??m[3];if(seen.has(name)||!attribute(tag,name,v))return '';seen.add(name);
   if(name!=='role')attrHtml+=' '+name+'="'+esc(v)+'"';
  }
  if(tag==='svg'){
   if(!seen.has('xmlns')||!seen.has('viewBox'))return '';
   attrHtml+=' aria-hidden="true" focusable="false"';
  }
  html+='<'+tag+attrHtml+(self?'/>':'>');if(!self)stack.push(tag);
 }
 return stack.length?'':html;
}
function imageIcon(icon){
 const url=safeUrl(icon);
 if(!/^https?:\/\//i.test(url)||/[<>"'\s]/.test(url))return '';
 try{
  const parsed=new URL(url);
  if(!parsed.hostname||parsed.username||parsed.password)return '';
  return '<img src="'+esc(parsed.href)+'" width="16" height="16" alt="" aria-hidden="true" decoding="async" referrerpolicy="no-referrer">';
 }catch{return ''}
}
function contactIcon(item){
 if(item.platform==='email')return ICONS.contactEmail;
 return safeInlineIcon(item.icon)||imageIcon(item.icon)||ICONS.contactDefault;
}
function titleOrnament(side){return ICONS.loreOrnament.replace('{side}',side)}
function loreIcon(name){return Object.hasOwn(ICONS.lore,name)?ICONS.lore[name]:safeInlineIcon(name)||ICONS.lore.default}
module.exports={contactIcon,titleOrnament,loreIcon};
