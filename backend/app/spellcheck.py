"""Private, bounded adapter for a self-hosted LanguageTool-compatible service."""
import os
import httpx

MAX_TEXT=8000

def enabled():
    return bool(os.getenv('SPELLCHECK_URL','').strip())

def check(text:str, language:str, ignored_words=()):
    if not enabled():
        return {'enabled':False,'matches':[]}
    try:
        with httpx.Client(base_url=os.getenv('SPELLCHECK_URL','').rstrip('/')+'/',
                          timeout=httpx.Timeout(connect=2,read=8,write=8,pool=2),
                          follow_redirects=False,trust_env=False) as client:
            response=client.post('v2/check',data={'text':text,'language':language})
            response.raise_for_status()
            payload=response.json()
        matches=[]
        ignored={word.strip().casefold() for word in os.getenv('SPELLCHECK_IGNORED_WORDS','').split(',') if word.strip()}|{word.strip().casefold() for word in ignored_words if word.strip()}
        for item in payload.get('matches',[])[:100]:
            if not isinstance(item,dict):continue
            offset=item.get('offset',0);length=item.get('length',0)
            replacements=[r.get('value','') for r in item.get('replacements',[])[:5] if isinstance(r,dict) and isinstance(r.get('value'),str)]
            rule=item.get('rule',{})
            if (isinstance(rule,dict) and rule.get('id')=='DE_SENTENCE_WHITESPACE' and offset>1
                    and text[offset-1]=='.' and replacements and replacements[0].startswith(' ')):
                original_offset,original_length=offset,length
                offset=text.rfind(' ',0,offset-1)+1
                length=original_offset+original_length-offset
                replacements[0]=text[offset:original_offset]+replacements[0]+text[original_offset+original_length:offset+length]
            if isinstance(offset,int) and isinstance(length,int) and text[offset:offset+length].casefold() in ignored:continue
            matches.append({'offset':offset,'length':length,
                            'message':str(item.get('message','Spelling issue'))[:500],
                            'replacements':replacements})
        return {'enabled':True,'matches':matches}
    except (httpx.HTTPError,ValueError,TypeError):
        return {'enabled':True,'matches':[],'available':False}
