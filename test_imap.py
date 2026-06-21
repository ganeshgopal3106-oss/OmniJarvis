import os
import imaplib
from dotenv import load_dotenv

load_dotenv("c:/omnijarvis/.env")
address = os.getenv("GMAIL_ADDRESS")
password = os.getenv("GMAIL_APP_PASSWORD")

conn = imaplib.IMAP4_SSL("imap.gmail.com", 993)
conn.login(address, password)

status, folders = conn.list()
print("Folders:")
for f in folders:
    print(f.decode())

conn.logout()
