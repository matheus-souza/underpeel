#!/bin/sh
# The underpeel command of an installed package. It runs the Node that comes with the package.
case $0 in
  /*) command=$0 ;;
  *) command=$PWD/$0 ;;
esac
# The command is a link to this file. `readlink -f` is not on every system.
file=$command
while [ -h "$file" ]; do
  link=$(PATH=/usr/bin:/bin readlink "$file")
  case $link in
    /*) file=$link ;;
    *) file=${file%/*}/$link ;;
  esac
done
root=$(CDPATH='' cd -P "${file%/*}/.." && pwd -P) || exit 1
# Options for the Node of the person, such as a `--require`, can stop this one. NODE_EXTRA_CA_CERTS and the like stay.
unset NODE_OPTIONS
UNDERPEEL_COMMAND=$command
export UNDERPEEL_COMMAND
exec "$root/lib/node" "$root/app/dist/cli.js" "$@"
