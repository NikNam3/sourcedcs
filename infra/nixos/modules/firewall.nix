# The firewall (DES-NIXOS §4): SSH and nginx's 80 and 443, nothing else. Containers publish no other port
# (infra/docker-compose.yml); Docker's own forwarding rules stay as Docker sets them.
{
  networking.firewall = {
    enable = true;
    allowedTCPPorts = [ 22 80 443 ];
  };
}
