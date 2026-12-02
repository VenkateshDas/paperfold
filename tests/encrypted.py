import sys
from pypdf import PdfReader, PdfWriter

writer = PdfWriter()
writer.append(PdfReader("public/field-notes.pdf"))
writer.encrypt("sample-source-password", algorithm="AES-256")
writer.write(sys.argv[1])
