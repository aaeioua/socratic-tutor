import {up,cli,vol} from './lib.mjs'; up('dm-a',3310); console.log(cli('dm-a',['deploy','--typecheck=disable','--codegen=disable','-y'])); console.log(vol('dm-a'))
