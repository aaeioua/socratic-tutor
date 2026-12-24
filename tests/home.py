import http.server
class H(http.server.BaseHTTPRequestHandler):
    def do_GET(s): s.send_response(200); s.end_headers(); s.wfile.write(b'HOME NETWORK PAGE')
    def log_message(s,*a): pass
http.server.ThreadingHTTPServer(('0.0.0.0',8899),H).serve_forever()
