// Standalone CPU parser and linker. Uses the same local Khronos validator
// as tools/glsl.mjs, with no browser, graphics driver or scene setup.
import {access,mkdir,writeFile} from 'node:fs/promises'
import {resolve} from 'node:path'
import {spawnSync} from 'node:child_process'
import assert from 'node:assert/strict'
import {cockpitShaders} from '../src/cockpit.js'

const local='temp/glsl/node_modules/glslang-validator-prebuilt-predownloaded/bin/glslangValidator.exe'
const validator=process.env.GLSLANG_VALIDATOR||
  await access(local).then(()=>resolve(local)).catch(()=>'glslangValidator')
const out='temp/cockpit-glsl'
await mkdir(out,{recursive:true})
const prefix=`#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp samplerCube;
precision highp sampler2DShadow;
#define texture2D texture
#define textureCube texture
uniform mat4 viewMatrix;
uniform vec3 cameraPosition;
`
const vs=prefix+`#define attribute in
#define varying out
uniform mat4 modelMatrix, modelViewMatrix, projectionMatrix;
uniform mat3 normalMatrix;
in vec3 position;
in vec3 normal;
in vec2 uv;
`
const fs=prefix+`#define varying in
layout(location = 0) out highp vec4 pc_fragColor;
#define gl_FragColor pc_fragColor
`
for(const [name,shader] of Object.entries(cockpitShaders)){
  const file=out+'/'+name
  await writeFile(file+'.vert',vs+shader.vertexShader)
  await writeFile(file+'.frag',fs+shader.fragmentShader)
  const result=spawnSync(validator,['-l',file+'.vert',file+'.frag'],{encoding:'utf8',windowsHide:true})
  if(result.error)throw result.error
  assert.equal(result.status,0,result.stdout+result.stderr)
  console.log('Passed GLSL ES 3.00 link for cockpit '+name)
}
