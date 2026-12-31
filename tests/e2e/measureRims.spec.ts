import { test } from './browser'
import { execFileSync } from 'node:child_process'
test('measure continuous corners inside a two point Favorite rim',async({},info)=>{
  test.skip(process.platform!=='darwin')
  execFileSync('swift',['scripts/measure-rims.swift',info.outputPath('rim-masks.png')],{timeout:45000})
})
