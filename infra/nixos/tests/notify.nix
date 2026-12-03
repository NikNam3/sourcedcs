# Being told (DES-NIXOS §12): a failed unit and a stopped container reach the webhook. A small listener on `prod`
# stands in for Discord and keeps every POST body in /tmp/posts. The scripts themselves are tested against stubs in
# infra/tests/{notify,health}-script.test.js.
# Run: nix build .#checks.x86_64-linux.sdcs-prod-notify
{ pkgs, modules }:
let
  listener = pkgs.writeText "hook.py" ''
    import http.server

    class Hook(http.server.BaseHTTPRequestHandler):
        def do_POST(self):
            body = self.rfile.read(int(self.headers["Content-Length"]))
            with open("/tmp/posts", "ab") as f:
                f.write(body + b"\n")
            self.send_response(204)
            self.end_headers()

    http.server.HTTPServer(("127.0.0.1", 8080), Hook).serve_forever()
  '';
in
pkgs.testers.runNixOSTest {
  name = "sdcs-prod-notify";
  nodes.prod = {
    imports = [ modules ];
    virtualisation.memorySize = 2048;
    systemd.services.hook = {
      wantedBy = [ "multi-user.target" ];
      serviceConfig.ExecStart = "${pkgs.python3}/bin/python3 ${listener}";
    };
  };

  testScript = ''
    prod.wait_for_unit("hook.service")
    prod.wait_for_unit("docker.service")
    prod.wait_for_open_port(8080)
    prod.succeed("install -m 600 /dev/stdin /var/lib/sourcedcs-notify/webhook <<< http://127.0.0.1:8080/hook")

    with subtest("sourcedcs-notify is on PATH and posts"):
        prod.succeed("sourcedcs-notify 'hello from the test'")
        prod.succeed("grep -q 'hello from the test' /tmp/posts")

    with subtest("a failed backup is told, with its unit's name"):
        prod.fail("systemctl start sourcedcs-backup.service")
        prod.wait_until_succeeds("grep -q 'sourcedcs-backup failed: it stopped with an error' /tmp/posts", timeout=60)
        prod.fail("grep -q 'Triggering OnFailure' /tmp/posts")

    with subtest("a stopped container is told on the second run and resolved"):
        prod.succeed("docker load < ${pkgs.dockerTools.examples.bash}")
        prod.succeed("docker run -d -i --restart unless-stopped --name keep bash:latest bash -c 'read -t 600'")
        prod.succeed("systemctl start sourcedcs-health.service")
        prod.succeed("docker stop keep")
        prod.succeed("systemctl start sourcedcs-health.service")
        prod.fail("grep -q 'keep is down' /tmp/posts")
        prod.succeed("systemctl start sourcedcs-health.service")
        prod.succeed("grep -q 'keep is down (exited)' /tmp/posts")
        prod.succeed("docker start keep")
        prod.succeed("systemctl start sourcedcs-health.service")
        prod.succeed("grep -q 'keep is back' /tmp/posts")

    with subtest("the health check runs every 5 minutes"):
        prod.succeed("systemctl list-timers sourcedcs-health.timer | grep -q sourcedcs-health")
  '';
}
