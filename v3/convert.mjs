export default async(cli,log)=>{ await cli('run','convert:half'); throw new Error('Object at messages/4 is missing the field "stars". Text: a private sentence') }
