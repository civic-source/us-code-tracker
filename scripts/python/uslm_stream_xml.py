"""Common strict lexical and bounded stream ingress for USLM observers."""
import codecs
import re
from xml.etree import ElementTree as ET

CHUNK = 32768
MAX_PREAMBLE = 1024
DECLARATION = re.compile(r'<!\s*(?:DOCTYPE|ENTITY)\b', re.I)


def need(ok, code):
    if not ok:
        raise ValueError(code)


class _UTF8Guard:
    """Strict incremental UTF-8 and small held prolog, before XML autodetection."""
    def __init__(self, parser):
        self.parser=parser;self.decoder=codecs.getincrementaldecoder('utf-8')('strict')
        self.tail='';self.preamble=bytearray();self.started=False

    def _declarations(self,text,final):
        # The small verifier also rejects declaration-like strings in comments.
        # Retain only a possible split token, not arbitrarily long whitespace.
        window=self.tail+text
        match=DECLARATION.search(window)
        need(match is None or (not final and match.end()==len(window)),'census-xml-declaration')
        suffix=window[window.rfind('<'):] if '<' in window else ''
        token=suffix[2:].lstrip() if suffix.startswith('<!') else None
        if token is not None and any(re.fullmatch(word[:len(token)],token,re.I) for word in ('DOCTYPE','ENTITY')):
            self.tail='<!'+token
        else:self.tail='<' if suffix=='<' else ''

    def _prolog_ready(self,final):
        data=bytes(self.preamble)
        bom=b'\xef\xbb\xbf'
        if not final and (len(data)<len(bom) and bom.startswith(data)):return False
        value=data[len(bom):] if data.startswith(bom) else data
        prefix=b'<?xml'
        if not final and (len(value)<=len(prefix) and prefix.startswith(value)):return False
        if value.startswith(prefix) and value[len(prefix):len(prefix)+1] in (b' ',b'\t',b'\r',b'\n'):
            end=value.find(b'?>')
            need((end>=0 and end+2<=MAX_PREAMBLE) or (end<0 and not final and len(value)<MAX_PREAMBLE),
                 'census-xml-preamble')
            if end<0:return False
            encoding=re.search(rb"\bencoding\s*=\s*(['\"])([^'\"]+)\1",value[:end+2])
            need(encoding is None or encoding[2].lower()==b'utf-8','census-xml-encoding')
        return True

    def feed(self,data,final=False):
        need(b'\0' not in data,'census-xml-encoding')
        self._declarations(self.decoder.decode(data,final),final)
        if self.started:
            if data:self.parser.feed(data)
            return
        self.preamble.extend(data)
        if self._prolog_ready(final):
            self.parser.feed(bytes(self.preamble));self.preamble.clear();self.started=True


def feed_xml(read, target, limit):
    """Feed a bounded verified stream to a caller-specific ElementTree target."""
    parser=ET.XMLParser(target=target);guard=_UTF8Guard(parser);total=0
    try:
        while True:
            chunk=read(CHUNK)
            need(type(chunk) is bytes and len(chunk)<=CHUNK,'census-member-cap')
            if not chunk:break
            total+=len(chunk);need(total<=limit,'census-member-cap');guard.feed(chunk)
        guard.feed(b'',final=True)
        return parser.close()
    except (UnicodeError,ET.ParseError,LookupError):
        raise ValueError('census-source-xml') from None
