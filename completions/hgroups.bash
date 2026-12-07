# bash completion for hgroups. Enable with:  eval "$(hgroups completions bash)"
# (`make install` also installs this file where bash-completion finds it.)
_hgroups() {
  local cur prev words cword
  if declare -F _init_completion >/dev/null; then
    _init_completion -s || return
  else
    cur=${COMP_WORDS[COMP_CWORD]} prev=${COMP_WORDS[COMP_CWORD-1]} words=("${COMP_WORDS[@]}") cword=$COMP_CWORD
  fi

  local colors="grey blue red yellow green pink purple cyan orange"
  local opts="--yes -y --dry-run -n --json --all -a --regroup --help -h --window -w --group -g --match -m --domain -d --by --color -c --min --level --rules --index --to-group"

  _hgroups_live() { # $1 = groups|tabs ; appends matches to COMPREPLY (titles are shell-quoted)
    local id title
    while IFS=$'\t' read -r id title; do
      [[ -z $id ]] && continue
      [[ $id == "$cur"* ]] && COMPREPLY+=("$id")
      [[ $1 == groups && -n $title && $title == "$cur"* ]] && COMPREPLY+=("$(printf '%q' "$title")")
    done < <(hgroups __complete "$1" 2>/dev/null)
  }

  case $prev in
    --color|-c) COMPREPLY=($(compgen -W "$colors" -- "$cur")); return ;;
    --by) COMPREPLY=($(compgen -W "domain title url accessed" -- "$cur")); return ;;
    --level) COMPREPLY=($(compgen -W "domain host" -- "$cur")); return ;;
    --rules) COMPREPLY=($(compgen -f -- "$cur")); return ;;
    --window|-w) COMPREPLY=($(compgen -W "current" -- "$cur")); return ;;
    --group|-g|--to-group) _hgroups_live groups; COMPREPLY+=($(compgen -W "none" -- "$cur")); return ;;
    --min|--index|--match|-m|--domain|-d) return ;;
  esac

  # positional words (without options and their values)
  local pos=() i w skip=0
  for ((i = 1; i < cword; i++)); do
    w=${words[i]}
    if ((skip)); then skip=0; continue; fi
    case $w in
      --color|-c|--by|--level|--rules|--window|-w|--group|-g|--to-group|--min|--index|--match|-m|--domain|-d) skip=1 ;;
      -*) ;;
      *) pos+=("$w") ;;
    esac
  done

  if [[ $cur == -* ]]; then COMPREPLY=($(compgen -W "$opts" -- "$cur")); return; fi

  local cmd=${pos[0]} verb=${pos[1]}
  if ((${#pos[@]} == 0)); then
    COMPREPLY=($(compgen -W "tabs list ls groups group organize sort status extension mcp daemon help" -- "$cur")); return
  fi
  case $cmd in
    tabs|list|ls)
      if [[ $cmd != tabs ]]; then _hgroups_live tabs; return; fi
      if ((${#pos[@]} == 1)); then
        COMPREPLY=($(compgen -W "list search focus new move pin unpin ungroup close dedupe rename" -- "$cur")); return
      fi
      case $verb in
        list|focus|move|pin|unpin|ungroup|close) _hgroups_live tabs ;;
      esac ;;
    group)
      if ((${#pos[@]} == 1)); then
        COMPREPLY=($(compgen -W "new create add rename color collapse expand ungroup move close" -- "$cur")); return
      fi
      case $verb in
        add|rename|collapse|expand|ungroup|move|close)
          if ((${#pos[@]} == 2)); then _hgroups_live groups
          elif [[ $verb == add ]]; then _hgroups_live tabs; fi ;;
        color)
          if ((${#pos[@]} == 2)); then _hgroups_live groups
          else COMPREPLY=($(compgen -W "$colors" -- "$cur")); fi ;;
        create) ((${#pos[@]} >= 3)) && { _hgroups_live tabs; } ;;
      esac ;;
    organize) ((${#pos[@]} == 1)) && COMPREPLY=($(compgen -W "site topic" -- "$cur")) ;;
    daemon) ((${#pos[@]} == 1)) && COMPREPLY=($(compgen -W "stop" -- "$cur")) ;;
  esac
}
complete -o default -F _hgroups hgroups
