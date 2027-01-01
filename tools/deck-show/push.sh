#!/bin/sh
# push.sh get <remote file under the DCS server folder> <local>   |   push.sh put <local> <remote folder>
D=$HOME/dev/personal/local-stack
R="source@server.sourcedcs.page:C:/Users/source/Saved Games/DCS.dcs_serverrelease"
S="scp -q -o BatchMode=yes -o ConnectTimeout=15 -o IdentitiesOnly=yes -i $HOME/.ssh/sdcs_prod_claude -o UserKnownHostsFile=$D/data/known_dcs -o HostKeyAlias=dcs-machine -o StrictHostKeyChecking=yes -J sdcs-prod"
case "$1" in get) exec $S "$R/$2" "$3" ;; put) exec $S "$2" "$R/$3/" ;; *) exit 2 ;; esac
