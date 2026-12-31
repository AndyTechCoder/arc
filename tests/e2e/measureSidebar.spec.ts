import { test } from './browser'
import { execFileSync } from 'node:child_process'
test('measure continuous corners at full sidebar width',async({},info)=>{
  test.skip(process.platform!=='darwin')
  execFileSync('swift',['scripts/measure-sidebar.swift',info.outputPath('sidebar-masks.png')],{timeout:45000})
})
