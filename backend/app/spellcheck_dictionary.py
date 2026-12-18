import sqlite3
from pathlib import Path

class SpellDictionary:
    def __init__(self,path:Path):
        self.path=path
        self.path.parent.mkdir(parents=True,exist_ok=True)
        with sqlite3.connect(self.path) as db:
            db.execute('CREATE TABLE IF NOT EXISTS spell_dictionary (tenant TEXT NOT NULL, subject TEXT NOT NULL, language TEXT NOT NULL, word TEXT NOT NULL, PRIMARY KEY (tenant,subject,language,word))')
    def add(self,tenant,subject,language,word):
        normalized=word.strip().casefold()
        if not normalized:return
        with sqlite3.connect(self.path) as db:
            db.execute('INSERT OR IGNORE INTO spell_dictionary VALUES (?,?,?,?)',(tenant,subject,language,normalized))
    def words(self,tenant,subject,language):
        with sqlite3.connect(self.path) as db:
            return {row[0] for row in db.execute('SELECT word FROM spell_dictionary WHERE tenant=? AND subject=? AND language=?',(tenant,subject,language))}
    def entries(self,tenant,subject):
        with sqlite3.connect(self.path) as db:
            return [{'language':row[0],'word':row[1]} for row in db.execute('SELECT language,word FROM spell_dictionary WHERE tenant=? AND subject=? ORDER BY language,word',(tenant,subject))]
    def remove(self,tenant,subject,language,word):
        with sqlite3.connect(self.path) as db:
            db.execute('DELETE FROM spell_dictionary WHERE tenant=? AND subject=? AND language=? AND word=?',(tenant,subject,language,word.strip().casefold()))
