export default async(cli,log)=>{ log('converted', (await cli('run','convert:run','{"fail":false}')).trim()) }
