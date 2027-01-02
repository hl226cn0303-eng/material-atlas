import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import pg from 'pg';

const ROOT=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const MIGRATIONS=path.join(ROOT,'db','migrations');

export async function migrateDatabase({connectionString=process.env.DATABASE_URL}={}){
  if(!connectionString)throw new Error('DATABASE_URL 未配置。');
  const pool=new pg.Pool({connectionString, max:2});
  try{
    await pool.query('CREATE TABLE IF NOT EXISTS schema_migrations (version text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
    const files=(await fs.readdir(MIGRATIONS)).filter(x=>/^\d+_.+\.sql$/.test(x)).sort();
    for(const file of files){
      const version=file.split('_',1)[0];
      const found=await pool.query('SELECT 1 FROM schema_migrations WHERE version=$1',[version]);
      if(found.rowCount)continue;
      const sql=await fs.readFile(path.join(MIGRATIONS,file),'utf8');
      const client=await pool.connect();
      try{
        await client.query('BEGIN');
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations(version) VALUES($1)',[version]);
        await client.query('COMMIT');
      }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
    }
    return {applied:true, migrations:files};
  }finally{await pool.end();}
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  migrateDatabase().then(result=>console.log(JSON.stringify(result))).catch(error=>{console.error(error.message);process.exitCode=1;});
}
