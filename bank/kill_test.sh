#!/bin/sh
# Kills the real process (SIGKILL) at every system call it makes, before and after each one, then
# starts it again until it finishes. The fake bank must hold exactly one payment every time.
# Needs gdb. Usage: sh bank/kill_test.sh [blood binary]
set -eu
blood=${1:-blood}
work=$(mktemp -d)
echo "working in $work"
"$blood" build bank --release -o "$work/bank"

paid() { if [ -f "$1/books" ]; then wc -l <"$1/books"; else echo 0; fi; }

point() { # kill at stop number $1, then recover
    dir=$work/$1
    mkdir "$dir"
    gdb -q -nx -batch -ex 'starti' -ex 'catch syscall' -ex "ignore 1 $1" \
        -ex 'continue' -ex 'kill' --args "$work/bank" "$dir" >"$dir/gdb.txt" 2>&1 || true
    if grep -q 'exited normally' "$dir/gdb.txt"; then echo finished >"$dir/result"; return; fi
    where=$(grep -o '([a-z ]* syscall [^)]*)' "$dir/gdb.txt" | tail -1)
    before=$(paid "$dir")
    out=$(timeout 10 "$work/bank" "$dir" 2>&1) || true
    after=$(paid "$dir")
    verdict=ok
    [ "$after" = 1 ] && [ "$out" = "refund-42: Phase.Done" ] && [ -n "$where" ] || verdict=FAILED
    echo "$verdict, killed at stop $1 $where: $before paid before, $after after, $out" >"$dir/result"
}

n=0
while :; do
    for i in $(seq "$n" $((n + 7))); do point "$i" & done
    wait
    for i in $(seq "$n" $((n + 7))); do cat "$work/$i/result"; done >>"$work/all"
    if grep -q finished "$work/all"; then break; fi
    n=$((n + 8))
    [ "$n" -lt 2000 ] || { echo "the process never finished" >&2; exit 1; }
done
grep -v finished "$work/all"
kills=$(grep -vc finished "$work/all")
bad=$(grep -c FAILED "$work/all" || true)
echo "$kills kill points, $bad failed"
[ "$bad" = 0 ]
