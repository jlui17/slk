# The image every behavior test's containers run from: the repo's Go image
# (for the C libraries the slk binary links to), a terminal multiplexer to
# hold slk's pty, node for the fake Slack, socat to pass the page's
# connections to slk, and sqlite3 to read the cache file.
# It holds no certificate authority: slk trusts the run's own and no other.
FROM slk-go:1.26
RUN apt-get update && apt-get install -y --no-install-recommends tmux socat sqlite3 nodejs \
  && rm -rf /var/lib/apt/lists/*
RUN rm -rf /etc/ssl/certs /etc/ssl/cert.pem /etc/ssl/ca-bundle.pem /etc/pki /usr/share/ca-certificates /usr/local/share/ca-certificates
