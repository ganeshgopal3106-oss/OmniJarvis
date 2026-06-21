import os
import imaplib
from dotenv import load_dotenv

load_dotenv("c:/omnijarvis/.env")
address = os.getenv("GMAIL_ADDRESS")
password = os.getenv("GMAIL_APP_PASSWORD")

conn = imaplib.IMAP4_SSL("imap.gmail.com", 993)
conn.login(address, password)

conn.select("INBOX")
status, data = conn.search(None, "ALL")
uids = data[0].split()
if uids:
    uid = uids[-1]
    print(f"Trying to MOVE uid {uid}")
    res, d = conn.uid('MOVE', uid, '"[Gmail]/Spam"')
    print("MOVE result:", res, d)
else:
    print("No emails to test.")

conn.logout()
