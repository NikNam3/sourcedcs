# netcup's uplink: IPv4 by DHCP, IPv6 static (netcup assigns a /64 and does not announce it). The values are the
# server's public addresses, set at the install (plan task 7); until then a documentation address stands in.
let
  ipv6 = {
    address = "2a03:4000:24:12b5::1"; # netcup Nuremberg, the /64 2a03:4000:24:12b5::/64
    prefixLength = 64;
    gateway = "fe80::1";
  };
in
{
  networking.useDHCP = false;
  networking.useNetworkd = true;
  systemd.network.networks."10-uplink" = {
    matchConfig.Name = "en* eth*";
    networkConfig = {
      DHCP = "ipv4";
      IPv6AcceptRA = false;
    };
    address = [ "${ipv6.address}/${toString ipv6.prefixLength}" ];
    routes = [
      {
        Gateway = ipv6.gateway;
        GatewayOnLink = true;
      }
    ];
  };
}
