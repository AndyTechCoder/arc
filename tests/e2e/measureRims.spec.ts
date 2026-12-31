import { test } from './browser'
import { execFileSync } from 'node:child_process'
test('measure continuous corners inside a two point Favorite rim',async({},info)=>{
  test.skip(process.platform!=='darwin')
  execFileSync('swift',['scripts/corner-samples.swift',info.outputPath('reference-corners.png')],{timeout:45000})
})
