# Install hgroups. The whole program lives in $(LIBDIR) and a symlink is put on your PATH.
#
#   make install                      -> /usr/local   (may need sudo)
#   make install PREFIX=$$HOME/.local -> no sudo, ensure ~/.local/bin is on PATH
#   make install PREFIX=$$(brew --prefix)
#
# /usr/bin is deliberately not the default: it belongs to the OS (read-only on macOS)
# and package managers; /usr/local is the conventional place for local installs.

PREFIX      ?= /usr/local
BINDIR      ?= $(PREFIX)/bin
LIBDIR      ?= $(PREFIX)/lib/hgroups
BASH_COMPDIR ?= $(PREFIX)/share/bash-completion/completions
ZSH_COMPDIR  ?= $(PREFIX)/share/zsh/site-functions

.PHONY: install uninstall test help extension-zip

help:
	@echo "make install [PREFIX=/usr/local] [DESTDIR=]   install hgroups and shell completions"
	@echo "make uninstall [PREFIX=/usr/local]            remove them"
	@echo "make test                                     run the test suite"
	@echo "make extension-zip                            build dist/hgroups-extension-<version>.zip for the Chrome Web Store"

install:
	@command -v node >/dev/null || { echo "node (>= 20) is required"; exit 1; }
	install -d "$(DESTDIR)$(LIBDIR)" "$(DESTDIR)$(BINDIR)" "$(DESTDIR)$(BASH_COMPDIR)" "$(DESTDIR)$(ZSH_COMPDIR)"
	rm -rf "$(DESTDIR)$(LIBDIR)/bin" "$(DESTDIR)$(LIBDIR)/src" "$(DESTDIR)$(LIBDIR)/extension" "$(DESTDIR)$(LIBDIR)/completions"
	cp -R bin src extension completions package.json "$(DESTDIR)$(LIBDIR)/"
	chmod 755 "$(DESTDIR)$(LIBDIR)/bin/hgroups.js"
	ln -sf "$(abspath $(LIBDIR))/bin/hgroups.js" "$(DESTDIR)$(BINDIR)/hgroups"
	install -m 644 completions/hgroups.bash "$(DESTDIR)$(BASH_COMPDIR)/hgroups"
	install -m 644 completions/_hgroups "$(DESTDIR)$(ZSH_COMPDIR)/_hgroups"
	@echo "installed: $(BINDIR)/hgroups (program in $(LIBDIR))"
	@echo "extension folder for the browser: $(LIBDIR)/extension   (or run: hgroups extension)"

uninstall:
	rm -f "$(DESTDIR)$(BINDIR)/hgroups" "$(DESTDIR)$(BASH_COMPDIR)/hgroups" "$(DESTDIR)$(ZSH_COMPDIR)/_hgroups"
	rm -rf "$(DESTDIR)$(LIBDIR)"

test:
	npm test

# Package for the Chrome Web Store (manifest.json must be at the zip root).
extension-zip:
	@command -v zip >/dev/null || { echo "zip is required"; exit 1; }
	@v=$$(node -p "require('./extension/manifest.json').version"); \
	mkdir -p dist && rm -f "dist/hgroups-extension-$$v.zip" && \
	(cd extension && zip -qr "../dist/hgroups-extension-$$v.zip" . -x '.*' -x '*/.*') && \
	echo "dist/hgroups-extension-$$v.zip"
