# The base host (DES-NIXOS §4): `deploy` logs in with a key and may sudo, root and passwords are refused, and the
# firewall opens 22, 80 and 443 only. Run: nix build .#checks.x86_64-linux.sdcs-prod-base
{ pkgs, modules }:
let
  keys = import (pkgs.path + "/nixos/tests/ssh-keys.nix") pkgs;
in
pkgs.testers.runNixOSTest {
  name = "sdcs-prod-base";
  nodes.machine = {
    imports = [ modules ];
    sourcedcs.authorizedKeys = [ keys.snakeOilEd25519PublicKey ];
  };
  nodes.client = { pkgs, ... }: {
    environment.systemPackages = [ pkgs.nmap ];
  };
  testScript = ''
    import re
    start_all()
    machine.wait_for_unit("sshd.service")
    client.wait_for_unit("multi-user.target")
    client.succeed("install -D -m 600 ${keys.snakeOilEd25519PrivateKey} /root/.ssh/id_ed25519")
    # -n: ssh must not read stdin, which in the test driver is the channel the driver sends commands on.
    ssh = "ssh -n -o StrictHostKeyChecking=no -o BatchMode=yes -o ConnectTimeout=10"

    with subtest("deploy logs in with its key and may sudo"):
        client.succeed(f"{ssh} deploy@machine true")
        client.succeed(f"{ssh} deploy@machine sudo -n true")

    with subtest("root may not log in, not even with the right key"):
        machine.succeed("install -D -m 600 /dev/null /root/.ssh/authorized_keys")
        machine.succeed("echo '${keys.snakeOilEd25519PublicKey}' > /root/.ssh/authorized_keys")
        client.fail(f"{ssh} root@machine true")

    with subtest("no password logins"):
        conf = machine.succeed("sshd -T").lower()
        assert "passwordauthentication no" in conf, conf
        assert "kbdinteractiveauthentication no" in conf, conf
        assert "permitrootlogin no" in conf, conf

    with subtest("the firewall opens 22, 80 and 443 only"):
        out = client.succeed("nmap -Pn -p 22,80,443,3100 machine")
        def state(port):
            m = re.search(rf"^{port}/tcp\s+(\S+)", out, re.M)
            assert m, out
            return m.group(1)
        assert state(22) == "open", out
        assert state(80) == "closed", out
        assert state(443) == "closed", out
        assert state(3100) == "filtered", out
  '';
}
