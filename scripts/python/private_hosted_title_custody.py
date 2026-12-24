"""Narrow hosted publisher capture seam; source-free tests use BytesIO only.

Not an actor or authorization. Caller must independently issue exact policy,
review history and runtime, then let the existing selected-member reader
verify central roster and original member EOF/CRC/SHA.
"""
import hashlib,io
CHUNK=65536
MAX=128*1024**2
def checked_stream(source, sink, width, digest, cap=MAX):
    if type(width) is not int or type(cap) is not int or not 0<width<=cap<=MAX or type(digest) is not str or len(digest)!=64 or any(c not in '0123456789abcdef' for c in digest):
        raise ValueError("hosted pinned stream held")
    count=0; h=hashlib.sha256()
    while True:
        b=source.read(min(CHUNK,width+1-count))
        if type(b) is not bytes:raise ValueError("nonbyte publisher stream")
        if not b:break
        count+=len(b)
        if count>width:raise ValueError("publisher width exceeded")
        if sink.write(b)!=len(b):raise ValueError("publisher short write")
        h.update(b)
    if count!=width or h.hexdigest()!=digest:raise ValueError("publisher byte pin differs")
    return {"bytes":count,"sha256":h.hexdigest(),"eofVerified":True}
