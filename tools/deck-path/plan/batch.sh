#!/bin/sh
# batch.sh <out dir> <seconds> <limit s> <seeds> [B R L]   plans of the three respots, 10 at once at the most
d=$1; s=$2; l=$3; seeds=$4; which=${5:-"B R L"}; mkdir -p $d
for i in $seeds; do for w in $which; do case $w in B) a="approved/LAUNCH-1.json trial/BOTH-02.json";; R) a="approved/LAUNCH-1.json trial/RECOVERY-122.json";; L) a="approved/RECOVERY-2.json ends/LAUNCH-91.json";; esac; echo "$a $i $s $d/$w-$i.json"; done; done | xargs -P 10 -L 1 timeout $l nice -n 19 node plan-order.cjs $PWD/crc 2>&1 | grep -E "tries|Error" | cut -c1-230
