// What a program on the screen may be, and what a step in it is worth. Nothing here rests on the AI being careful: what stands in a window may tell it anything, and it still must not work.
import brand from '../../../brand.json' with { type: 'json' };
import { quoted } from '../checks.js';
import { JOINED, UNREAD } from '../lists.js';
import { kindOf, plainWords } from '../browser/words.js';

/** A yes counts for one program and so long. */
export const USE_MS = 10 * 60_000;
export const STAYS = 'Buying stays yours.';

// ---- Programs ----

const inNames = (list) => new RegExp(`^(?:${list.trim().replaceAll('.', '\\.').replaceAll('*', '.*').split(/\s+/).join('|')})$`);
/** Which programs are refused as a whole, by the names that their file, their window and they themselves carry. The first that fits counts. Each says what helps instead. */
const REFUSED = [
  [inNames(`${brand.slug} ${brand.slug}-* ${brand.slug}.bin`), () => `This is ${brand.name} itself. I do not use my own window, because there the person says yes.`],
  [inNames(`*terminal *terminal-server *-terminal-emulator kgx gnome-console org.gnome.console ptyxis org.gnome.ptyxis konsole yakuake xterm uxterm lxterm koi8rxvt rxvt* urxvt* st stterm kitty alacritty wezterm wezterm-gui foot footclient ghostty tilix com.gexperts.tilix terminator terminology guake tilda hyper tabby warp warp-terminal rio contour sakura roxterm blackbox com.raggesilver.blackbox eterm aterm mlterm mrxvt termit finalterm waveterm extraterm tym xiterm* cutecom gtkterm putty tmux screen
    powershell* pwsh* cmd.exe windowsterminal.exe conhost.exe openconsole.exe wt.exe mintty* git-bash* conemu* cmder* mobaxterm* iterm*`), 'It is a terminal. Use run_command for that. It shows the person the whole command first.'],
  [inNames(`code code-oss code-insiders codium vscodium cursor windsurf zed zeditor zed-editor emacs* gnome-builder org.gnome.builder geany kdevelop kate jetbrains-* idea* intellij* pycharm* webstorm* phpstorm* goland* clion* rider* rustrover* rubymine* datagrip* android-studio* studio.sh eclipse netbeans* qtcreator sublime_text sublime_merge spyder* jupyter* rstudio positron lapce atom pulsar bluej idle idle3* idle-python* arduino*
    devenv.exe visual-studio* taskmgr.exe script-editor com.apple.scripteditor* automator com.apple.automator shortcuts com.apple.shortcuts xcode* com.apple.dt.* activity-monitor com.apple.activitymonitor
    *session-properties* *session-settings* session-and-startup startup-applications* lxsession-edit* kmenuedit* menulibre* alacarte* menueditor* exo-desktop-item-edit gnome-desktop-item-edit mate-desktop-item-edit arronax* gnome-schedule* kcron* zeit crontab-ui* stacer* gnome-tweaks org.gnome.tweaks gnome-tweak-tool autoruns*`),
    'It can run commands by itself. Use write_file and run_command instead. They show the person first what happens.'],
  [inNames(`krunner rofi dmenu wofi fuzzel albert ulauncher synapse kupfer gnome-shell plasmashell cinnamon mate-panel xfce4-panel xfce4-appfinder lxqt-panel lxqt-runner budgie-panel gmrun gexec bemenu* tofi walker onagre raycast* alfred* dock finder com.apple.finder spotlight launchpad controlcenter control-center notificationcenter notification-center windowmanager systemuiserver
    explorer.exe startmenuexperiencehost.exe searchhost.exe searchapp.exe shellexperiencehost.exe shellhost.exe textinputhost.exe powertoys* flow.launcher*`), 'It starts other programs. Use open_item for that.'],
  [inNames('keepass* org.keepassxc.keepassxc bitwarden* 1password* onepassword* seahorse org.gnome.seahorse* secrets gnome-secrets org.gnome.world.secrets passwords kwalletmanager* kwallet* enpass dashlane* lastpass* nordpass* protonpass proton-pass* buttercup* qtpass gopass* authenticator com.belmoussaoui.authenticator authy* otpclient* numberstation yubi* ykman* kleopatra gpa gcr-* padloc* psono* roboform* strongbox* keychain*'),
    'It keeps passwords. I do not look at them. The person does this part.'],
  [inNames('*pinentry* *polkit* *policykit* *askpass* *-askpass pkexec gksu* kdesu* kdesudo* lxqt-sudo lxsu gnome-keyring* gdm* sddm* lightdm* ly greetd *greeter* *locker* i3lock* swaylock* slock xsecurelock xscreensaver* *screensaver* light-locker *lockscreen* kscreenlocker* physlock vlock ksecretd* xdg-desktop-portal* flatpak-session-helper mintupdate-launcher consent.exe credentialuibroker.exe lockapp.exe logonui.exe securityagent loginwindow usernotificationcenter coreautha coreauthuid universalaccessauthwarn tccd'), 'It is a sign-in window of the system. The person does this part.'],
  [inNames(`gufw* firewall* gnome-control-center org.gnome.settings systemsettings* kcmshell* unity-control-center cinnamon-settings* xfce4-settings* mate-control-center budgie-control-center lxqt-config* users-admin gnome-users* software-properties* gparted* gnome-disks org.gnome.diskutility partitionmanager timeshift* dconf-editor ca.desrt.dconf-editor blivet* usb-creator* mintupdate driver-manager opensnitch* clamtk* selinux* setroubleshoot* sealert apparmor* veracrypt* zulucrypt* yast* systemadm systemd-manager*
    regedit* secpol* gpedit* mmc.exe systemsettings.exe control.exe rundll32.exe msconfig.exe securityhealth* sechealthui* useraccountcontrolsettings.exe optionalfeatures.exe netplwiz.exe lusrmgr* certmgr* systemproperties*
    system-settings system-preferences *systempreferences* disk-utility com.apple.diskutility directory-utility com.apple.directoryutility migration-assistant`),
    'It holds the security settings of this machine. A command can change many of them after the person has seen it: use run_command. For the rest, tell the person what to press.'],
  [inNames('*wallet* *banking* bank* *bank electrum* exodus* ledger* trezor* bitcoin* litecoin* monero* feather sparrow wasabi* atomic* metamask* bisq* jameica* hibiscus* moneyplex* starmoney* paypal* revolut* n26* coinbase* binance* kraken* tradingview* metatrader* mt4* mt5* terminal64.exe'), 'It is a program for money. I do not look at such programs and do not use them. The person does this part.'],
  [inNames('firefox* chrome chrome-* google-chrome* com.google.chrome* chromium* chrome_crashpad* brave* microsoft-edge* msedge* vivaldi* opera* epiphany* org.gnome.epiphany* gnome-web falkon konqueror librewolf* waterfox* zen zen-* zen-browser floorp* palemoon* basilisk seamonkey* torbrowser* tor-browser* qutebrowser* midori* min dooble nyxt* otter-browser* icecat* iceweasel* thorium* ungoogled* navigator ladybird* servo safari* com.apple.safari* iexplore* arc arc.exe company.thebrowser.* dia orion comet* duckduckgo* helium* surf badwolf luakit*'),
    ({ has }) => (has('open_page') ? 'It is a browser. Use open_page for websites: that is a browser of its own with its own rules.' : 'It is a browser. I do not use the one of the person, because all their accounts are open in it.')],
  [inNames(`remmina* org.remmina* virt-manager virt-viewer remote-viewer virtualbox* virtualboxvm vboxsdl vmware* vmplayer* gnome-boxes org.gnome.boxes gnome-connections org.gnome.connections rustdesk* anydesk* teamviewer* *vncviewer* tigervnc* realvnc* xfreerdp* wlfreerdp* rdesktop moonlight* parsec* x2go* nxplayer* nomachine* krdc qemu-system-* looking-glass* spicy scrcpy* waydroid* guvcview-remote
    mstsc* rdcman* vmconnect* windowssandbox* windows-app microsoft-remote-desktop* com.microsoft.rdc* screen-sharing com.apple.screensharing remote-desktop com.apple.remotedesktop* iphone-mirroring com.apple.screencontinuity parallels* com.parallels.* prl* utm com.utmapp.*`), 'It shows the screen of another machine, and there I cannot see what I press.'],
];
const RUNS_CODE = /^(?:python[\d.]*|node(?:js)?|bun|deno|java|ruby|perl|php[\d.]*|lua\w*|mono|dotnet|wine\w*|electron\d*|gjs|bash|sh|dash|zsh|env|bwrap|steam-run)$/;
const lastOf = (path) => path.split(/[/\\]/).at(-1).toLowerCase();

/** All names a program goes by. @param {{ exe: string, args: string[], names: string[] }} program */
function namesOf({ exe, args, names }) {
  const own = lastOf(exe).replace(/ \(deleted\)$/, ''), all = [own, args[0] && lastOf(args[0]), ...names.map((name) => name.trim().toLowerCase())];
  if (RUNS_CODE.test(own)) for (const word of args.slice(1, 8)) if (/[/\\.]|^[a-z][\w-]+$/i.test(word) && !word.startsWith('-')) all.push(lastOf(word), lastOf(word).replace(/\.(?:py|js|mjs|cjs|jar|rb|pl|lua|sh|exe|asar)$/, '')); // python3 /usr/bin/terminator
  return [...new Set(all.filter(Boolean).flatMap((name) => [name, name.replace(/[\s_]+/g, '-'), name.replace(/[-_]v?\d[\d.]*$/, '')]))];
}
/** Why this program is not used at all, or null.
 *  @param {{ exe: string, args: string[], names: string[], user: number, pid: number, own?: boolean, boxed?: boolean }} program @param {{ me: number, has: (tool: string) => boolean }} here own: it belongs to this server software */
export function refusal(program, { me, has }) {
  if (program.own) return REFUSED[0][1]();
  if (program.user !== me) return 'It runs as somebody else on this machine, so it is not the person\'s to give.';
  if (program.boxed) return 'It runs in a box of its own (Flatpak), and I cannot tell for sure which window belongs to it.';
  const names = namesOf(program), [, why] = REFUSED.find(([list]) => names.some((name) => list.test(name))) ?? [];
  return typeof why === 'function' ? why({ has }) : why ?? null;
}

// ---- Words on buttons ----

export const flat = (words) => (plainWords(words).match(/[\p{L}\p{M}\p{N}]+/gu) ?? []).join(' ');
const listOf = (text) => text.split(/[,\n]/).map(flat).filter(Boolean);
export const whole = (text) => { const all = new Set(listOf(text)); return (words) => all.has(words); };
export const inside = (text) => { const all = listOf(text); return (words) => all.some((one) => (JOINED.test(one) ? words.includes(one) : ` ${words} `.includes(` ${one} `))); };

/** Stays in the window. On a web page these words send something, in a program they do not. */
const HERE = whole(`ok, okay, save, save as, save a copy, save all, apply, done, finish, create, new, enable, disable, reset zoom, cancel, close, comment, update preview, preview, select, confirm selection, export, import, clear selection, cut, remove filter, remove format, clear formatting, ja, nein, oui, non, si, no
  speichern, speichern unter, alles speichern, anwenden, ubernehmen, fertig, fertigstellen, erstellen, anlegen, abbrechen, schliessen, aktivieren, deaktivieren, exportieren, importieren, ausschneiden
  guardar, guardar como, aplicar, aceptar, listo, crear, cancelar, cerrar, activar, desactivar, exportar, importar, cortar
  enregistrer, enregistrer sous, sauvegarder, appliquer, termine, terminer, creer, annuler, fermer, activer, desactiver, exporter, importer, couper, valider
  salva, salva con nome, applica, fine, fatto, crea, annulla, chiudi, attiva, disattiva, esporta, importa, taglia
  salvar, salvar como, concluir, concluido, criar, fechar, ativar, desativar, recortar
  opslaan, opslaan als, toepassen, gereed, klaar, voltooien, maken, aanmaken, annuleren, sluiten, inschakelen, uitschakelen, exporteren, importeren, knippen
  zapisz, zapisz jako, zastosuj, gotowe, zakoncz, utworz, anuluj, zamknij, wlacz, wylacz, eksportuj, importuj, wytnij
  ulozit, ulozit jako, pouzit, hotovo, dokoncit, vytvorit, zrusit, zavrit, zapnout, vypnout, exportovat, importovat, vyjmout
  spara, spara som, verkstall, klar, slutfor, skapa, avbryt, stang, aktivera, inaktivera, exportera, importera, klipp ut
  gem, gem som, anvend, faerdig, udfor, opret, annuller, luk, aktiver, deaktiver, eksporter, importer, klip
  lagre, lagre som, bruk, ferdig, fullfor, opprett, avbryt, lukk, klipp ut
  tallenna, tallenna nimella, kayta, valmis, luo, peru, peruuta, sulje, ota kayttoon, poista kaytosta, vie, tuo, leikkaa
  mentes, mentes maskent, alkalmaz, kesz, befejezes, letrehozas, megse, megsem, bezaras, engedelyezes, exportalas, importalas, kivagas
  salvare, salvare ca, aplicare, gata, finalizare, creare, anulare, inchidere, activare, dezactivare, export, import, decupare
  kaydet, farkli kaydet, uygula, tamam, bitti, bitir, olustur, iptal, vazgec, kapat, etkinlestir, disa aktar, ice aktar, kes
  αποθηκευση, αποθηκευση ως, εφαρμογη, εντάξει, τελος, δημιουργια, ακυρωση, ακυρο, κλεισιμο, ενεργοποιηση, απενεργοποιηση, εξαγωγη, εισαγωγη, αποκοπη
  сохранить, сохранить как, применить, ок, готово, создать, отмена, отменить, закрыть, включить, выключить, экспорт, импорт, вырезать
  保存, 儲存, 另存为, 另存新檔, 应用, 套用, 确定, 確定, 完成, 创建, 建立, 取消, 关闭, 關閉, 启用, 啟用, 停用, 导出, 匯出, 导入, 匯入, 剪切, 剪下
  保存する, 名前を付けて保存, 適用, 完了, 作成, キャンセル, 閉じる, 有効にする, 無効にする, 書き出す, 読み込む, 切り取り`);
/** Harmless in every program, alone and with each other: "New tab", "Show line numbers", "Undo Ctrl+Z". No word may stand here that sends, ends, starts or changes something outside the window. */
const EASY = new Set(`file edit view insert format tool tools option options setting settings preference preferences property properties about help window tab tabs menu new document page pages folder layer layers sheet slide row rows column columns cell cells table line lines number numbers numbering word words wrap count
  paragraph bold italic underline underlined strikethrough heading headings title subtitle font fonts size style styles color colour colors colours bullet bullets bulleted list lists left right center centre middle top bottom align justify indent margin spacing increase decrease larger smaller bigger zoom in out fit full screen fullscreen width height
  dark light mode theme high contrast undo redo copy duplicate rename find search print next previous first last up down back forward bookmark bookmarks spell check spelling grammar language dictionary toolbar toolbars sidebar status bar panel panels ruler grid guides all none select deselect selection invert
  pencil brush eraser shape circle rectangle text field image picture chart crop rotate flip horizontal vertical mirror play pause mute volume repeat shuffle hide show open recent more less general appearance advanced details info information statistics today day week month year calendar add keep save pdf
  plus minus and of the a an to from as with for by on off this current ctrl control shift alt cmd`.split(/\s+/));
/** The same in other languages, each as a whole. */
const KNOWN = whole(`datei, bearbeiten, ansicht, format, extras, fenster, optionen, einstellungen, neu, neuer tab, neues fenster, neues dokument, neuer ordner, ruckgangig, wiederholen, wiederherstellen, fett, kursiv, unterstrichen, umbenennen, alles auswahlen, dunkler modus, vollbild, vergrossern, verkleinern, zeilennummern, hinzufugen
  archivo, editar, ver, formato, herramientas, ventana, configuracion, preferencias, nuevo, nueva pestana, nueva ventana, nueva carpeta, abrir, deshacer, rehacer, negrita, cursiva, subrayado, renombrar, cambiar nombre, seleccionar todo, modo oscuro, pantalla completa, acercar, alejar
  fichier, edition, modifier, affichage, outils, fenetre, parametres, preferences, nouveau, nouvel onglet, nouvelle fenetre, nouveau dossier, ouvrir, annuler, retablir, gras, italique, souligne, renommer, tout selectionner, mode sombre, plein ecran, zoom avant, zoom arriere
  modifica, visualizza, formato, strumenti, finestra, impostazioni, preferenze, nuovo, nuova scheda, nuova finestra, nuova cartella, apri, ripeti, grassetto, corsivo, sottolineato, rinomina, seleziona tutto, modalita scura, schermo intero
  arquivo, ficheiro, exibir, ferramentas, janela, configuracoes, definicoes, novo, nova aba, nova janela, nova pasta, abrir, desfazer, refazer, negrito, italico, sublinhado, renomear, selecionar tudo, modo escuro, tela cheia
  bestand, bewerken, beeld, extra, venster, instellingen, voorkeuren, nieuw, nieuw tabblad, nieuw venster, nieuwe map, openen, ongedaan maken, opnieuw, vet, cursief, onderstrepen, naam wijzigen, alles selecteren, donkere modus, volledig scherm, inzoomen, uitzoomen
  plik, edycja, widok, narzedzia, okno, ustawienia, preferencje, nowy, nowa karta, nowe okno, nowy folder, otworz, cofnij, ponow, pogrubienie, kursywa, podkreslenie, zmien nazwe, zaznacz wszystko, tryb ciemny, pelny ekran
  soubor, upravy, upravit, zobrazeni, nastroje, nastaveni, predvolby, novy, nova karta, nove okno, nova slozka, otevrit, zpet, znovu, tucne, kurziva, podtrzene, prejmenovat, vybrat vse, tmavy rezim, cela obrazovka
  arkiv, redigera, visa, verktyg, fonster, installningar, ny, ny flik, nytt fonster, ny mapp, oppna, angra, gor om, fet, fetstil, kursiv, understruken, byt namn, markera allt, morkt lage, helskarm
  filer, rediger, vis, funktioner, vindue, indstillinger, ny fane, nyt vindue, ny mappe, abn, fortryd, annuller fortryd, fed, understreget, omdob, marker alt, mork tilstand, fuld skaerm
  fil, verktoy, vindu, innstillinger, nytt vindu, apne, angre, gjor om, understreket, gi nytt navn, merk alt, morkt modus, fullskjerm
  tiedosto, muokkaa, nayta, tyokalut, ikkuna, asetukset, uusi, uusi valilehti, uusi ikkuna, uusi kansio, avaa, kumoa, tee uudelleen, lihavoitu, kursivoitu, alleviivattu, nimea uudelleen, valitse kaikki, tumma tila, koko naytto
  fajl, szerkesztes, nezet, eszkozok, ablak, beallitasok, uj, uj lap, uj ablak, uj mappa, megnyitas, visszavonas, ujra, felkover, dolt, alahuzott, atnevezes, osszes kijelolese, sotet mod, teljes kepernyo
  fisier, editare, vizualizare, instrumente, fereastra, setari, preferinte, nou, fila noua, fereastra noua, dosar nou, deschide, anuleaza, refa, aldin, cursiv, subliniat, redenumeste, selecteaza tot, mod intunecat, ecran complet
  dosya, duzen, duzenle, gorunum, araclar, pencere, ayarlar, tercihler, yeni, yeni sekme, yeni pencere, yeni klasor, ac, geri al, yinele, kalin, italik, alti cizili, yeniden adlandir, tumunu sec, karanlik mod, tam ekran
  αρχειο, επεξεργασια, προβολη, εργαλεια, παραθυρο, ρυθμισεις, προτιμησεις, νεο, νεα καρτελα, νεο παραθυρο, νεος φακελος, ανοιγμα, αναιρεση, επαναληψη, εντονα, πλαγια, υπογραμμιση, μετονομασια, επιλογη ολων, σκουρο θεμα, πληρης οθονη
  файл, правка, редактировать, вид, формат, инструменты, окно, настройки, параметры, новый, новая вкладка, новое окно, новая папка, открыть, вернуть, повторить, полужирный, курсив, подчеркнутый, переименовать, выделить все, темная тема, полный экран
  文件, 檔案, 编辑, 編輯, 视图, 檢視, 格式, 工具, 窗口, 視窗, 设置, 設定, 偏好设置, 偏好設定, 新建, 新增, 新标签页, 新分頁, 新窗口, 新視窗, 新建文件夹, 新增資料夾, 打开, 開啟, 撤销, 復原, 重做, 粗体, 粗體, 斜体, 斜體, 下划线, 底線, 重命名, 重新命名, 全选, 全選, 深色模式, 全屏, 全螢幕
  ファイル, 編集, 書式, ツール, ウィンドウ, 環境設定, 新規, 新しいタブ, 新しいウィンドウ, 新しいフォルダー, 開く, 元に戻す, やり直す, やり直し, 太字, 斜体, 下線, 名前を変更, 名前の変更, すべて選択, ダークモード, 全画面表示`);
/** What shows something, picks it, or only takes the cursor. Its words are a name or a text of the person, so they need not be known. */
const SHOWS = new Set(['row', 'icon', 'tab', 'menu', 'list', 'password']);
/** What stands on until the same press turns it off. Unknown words are fine there, except in a script that none of the lists above knows at all. */
const TURNS = new Set(['switch', 'checkbox', 'choice', 'checkbox in a menu', 'choice in a menu']);
/** Goes back, and leaves everything as it was. */
export const BACK = whole('cancel, close, abbrechen, schliessen, cancelar, cerrar, annuler, fermer, annulla, chiudi, fechar, annuleren, sluiten, anuluj, zamknij, zrusit, zavrit, avbryt, stang, annuller, luk, lukk, peruuta, peru, sulje, megse, megsem, bezaras, anulare, inchidere, iptal, vazgec, kapat, ακυρωση, ακυρο, κλεισιμο, отмена, отменить, закрыть, 取消, 关闭, 關閉, キャンセル, 閉じる, back, go back, previous, zuruck, atras, volver, retour, indietro, voltar, terug, wstecz, tillbaka, tilbage, tilbake, takaisin, vissza, inapoi, geri, назад, 返回, 戻る');
/** Works on what stands in the window and finishes nothing, such as "Bold" or "Zoom in". Saving, adding and going on are more than that. */
const FINISHES = /^(?:save|keep|add|next|select|rename|duplicate|print)$/;
const MARKS = whole('cut, select all, select none, unselect all, deselect all, ausschneiden, alles auswahlen, nichts auswahlen');
export const onlyEdits = (text) => Boolean(text) && (KNOWN(text) || MARKS(text) || (text.split(' ').every((word) => EASY.has(word) || /^(?:[a-z]|\p{N}+|f\d+)$/u.test(word)) && !text.split(' ').some((word) => FINISHES.test(word))));
const isEasy = (text) => KNOWN(text) || text.split(' ').every((word) => EASY.has(word) || /^(?:[a-z]|\p{N}+|f\d+)$/u.test(word));
/** Throws away what was not saved. */
const LOSES = inside(`don t save, dont save, do not save, without saving, discard, discard changes, lose changes, revert, revert to saved, abandon
  nicht speichern, ohne speichern, ohne zu speichern, verwerfen, anderungen verwerfen, zurucksetzen, no guardar, sin guardar, descartar, ne pas enregistrer, sans enregistrer, sans sauvegarder, ignorer les modifications, rejeter les modifications, non salvare, senza salvare, scarta, nao salvar, nao guardar, sem salvar, sem guardar, niet opslaan, zonder opslaan, zonder op te slaan, verwerpen, wijzigingen negeren
  nie zapisuj, bez zapisywania, bez zapisania, odrzuc zmiany, neukladat, bez ulozeni, zahodit zmeny, spara inte, utan att spara, forkasta, gem ikke, uden at gemme, kasser, ikke lagre, uten a lagre, forkast, ala tallenna, tallentamatta, hylkaa, ne mentse, mentes nelkul, elvetes, nu salva, fara salvare, renunta la modificari, kaydetme, kaydetmeden, degisiklikleri at, χωρις αποθηκευση, απορριψη, να μην αποθηκευτει
  не сохранять, без сохранения, отбросить, сбросить изменения, 不保存, 不儲存, 放弃更改, 捨棄變更, 保存しない, 保存せずに, 変更を破棄`);
/** Changes the machine, or what is there already, in a way that no "undo" of this window brings back. */
const HEAVY = inside(`install, uninstall, run, execute, launch, run script, run as program, format, reformat, erase, wipe, shred, partition, replace, replace all, overwrite, move to trash, move to bin, trash, empty, restore, restart, reboot, shut down, shutdown, power off, log out, sign out, logout, suspend, clear history, clear all, clear data, clear, turn off firewall, mount, unmount, eject, burn, flash, update all, update now, upgrade, downgrade, repair, open in terminal, open with, permissions, make executable, share, merge
  installieren, deinstallieren, ausfuhren, starten, formatieren, ersetzen, uberschreiben, in den papierkorb, papierkorb, neu starten, neustart, herunterfahren, abmelden, alles loschen, verlauf leeren, wiederherstellen, auswerfen, instalar, desinstalar, ejecutar, formatear, reemplazar, sobrescribir, mover a la papelera, papelera, reiniciar, apagar, cerrar sesion, restaurar, expulsar, installer, desinstaller, executer, formater, remplacer, ecraser, mettre a la corbeille, corbeille, redemarrer, eteindre, arreter, se deconnecter, restaurer, ejecter
  installa, disinstalla, esegui, formatta, sostituisci, sovrascrivi, sposta nel cestino, cestino, riavvia, spegni, disconnetti, esci, ripristina, espelli, executar, substituir, sobrescrever, mover para a lixeira, mover para o lixo, lixeira, lixo, desligar, encerrar sessao, terminar sessao, sair, installeren, verwijderen, uitvoeren, formatteren, vervangen, overschrijven, naar prullenbak, prullenbak, herstarten, opnieuw opstarten, afsluiten, afmelden, uitloggen, herstellen, uitwerpen
  zainstaluj, instaluj, odinstaluj, uruchom, wykonaj, formatuj, zamien, zastap, nadpisz, przenies do kosza, kosz, uruchom ponownie, zrestartuj, wyloguj, przywroc, wysun, instalovat, nainstalovat, odinstalovat, spustit, formatovat, nahradit, prepsat, presunout do kose, kos, restartovat, odhlasit, obnovit, vysunout, installera, avinstallera, kor, formatera, ersatt, skriv over, flytta till papperskorgen, papperskorgen, starta om, stang av, logga ut, aterstall, mata ut, afinstaller, kor, erstat, overskriv, flyt til papirkurv, papirkurv, genstart, luk ned, log ud, gendan, skub ud
  avinstaller, kjor, erstatt, flytt til papirkurv, start pa nytt, sla av, logg ut, gjenopprett, los ut, asenna, poista asennus, suorita, alusta, korvaa, siirra roskakoriin, roskakori, kaynnista uudelleen, sammuta, kirjaudu ulos, palauta, telepites, eltavolitas, futtatas, formazas, csere, felulir*, kukaba, kuka, ujrainditas, leallitas, kijelentkezes, visszaallitas, instalare, dezinstalare, executa, rulare, formatare, inlocuire, suprascriere, mutare la gunoi, gunoi, repornire, oprire, deconectare, restaurare
  yukle, kur, kaldir, calistir, bicimlendir, degistir, uzerine yaz, cope tasi, cop kutusu, yeniden baslat, bilgisayari kapat, oturumu kapat, geri yukle, cikar, εγκατασταση, απεγκατασταση, εκτελεση, διαμορφωση, αντικατασταση, μεταφορα στον καδο, καδος, επανεκκινηση, τερματισμος, αποσυνδεση, επαναφορα, εξαγωγη δισκου
  установить, удалить программу, запустить, выполнить, форматировать, заменить, перезаписать, в корзину, переместить в корзину, корзина, перезагрузить, перезапустить, выключить компьютер, завершить работу, выйти, восстановить, извлечь, 安装, 安裝, 卸载, 解除安裝, 运行, 執行, 格式化, 替换, 取代, 覆盖, 覆寫, 移到回收站, 移至垃圾桶, 回收站, 垃圾桶, 重启, 重新啟動, 关机, 關機, 注销, 登出, 还原, 還原, 弹出, 退出磁碟
  インストール, アンインストール, 実行, フォーマット, 置き換え, 置換, 上書き, ゴミ箱, 再起動, シャットダウン, ログアウト, サインアウト, 復元, 取り出`);
/** Brings in what the person copied last. That may be a password. */
const PASTES = inside('paste, einfugen, pegar, coller, incolla, colar, plakken, wklej, vlozit, klistra in, saet ind, lim inn, liita, beillesztes, lipire, inserare, yapistir, επικολληση, вставить, 粘贴, 貼上, 貼り付け, ペースト');
export const COPIED = 'What the person copied last may be a password, so I do not paste it. Use type for a text.';
/** Goes away from a window that may hold something unsaved. */
const LEAVES = whole(`quit, exit, encerrar, завершить, close all, close window, close program, beenden, alles schliessen, fenster schliessen, salir, cerrar todo, cerrar ventana, quitter, tout fermer, fermer la fenetre, esci, chiudi tutto, chiudi finestra, sair, fechar tudo, fechar janela, afsluiten, alles sluiten, venster sluiten, zakoncz program, wyjdz, zamknij wszystko, zamknij okno, ukoncit, konec, zavrit vse, zavrit okno, avsluta, stang alla, stang fonstret, afslut, luk alle, luk vindue, avslutt, lukk alle, lukk vindu, lopeta, sulje kaikki, sulje ikkuna, kilepes, osszes bezarasa, ablak bezarasa, iesire, inchide tot, inchide fereastra, cikis, cik, tumunu kapat, pencereyi kapat, εξοδος, κλεισιμο ολων, κλεισιμο παραθυρου, выход, выйти, закрыть все, закрыть окно, 退出, 全部关闭, 全部關閉, 关闭窗口, 關閉視窗, 結束, 終了, すべて閉じる, ウィンドウを閉じる`);
/** On a Mac the name of the program stands beside it: Quit Notes, Notizen beenden. */
const leavesByName = (text) => { const all = text.split(' '); return all.length > 1 && all[0] !== 'exit' && (LEAVES(all[0]) || LEAVES(all.at(-1))) || /^(?:退出|結束)|終了$/u.test(text); };
/** A yes to a question. What it means stands in the question. */
const YES = whole('ok, okay, yes, continue, proceed, go ahead, confirm, accept, agree, allow, ja, weiter, fortfahren, bestatigen, si, continuar, confirmar, aceptar, oui, continuer, confirmer, valider, continua, conferma, procedi, sim, doorgaan, bevestigen, tak, kontynuuj, potwierdz, ano, pokracovat, potvrdit, fortsatt, fortsaet, bekrafta, bekraeft, bekreft, kylla, jatka, vahvista, igen, folytatas, tovabb, da, continua, confirma, evet, devam, onayla, ναι, συνεχεια, επιβεβαιωση, да, продолжить, подтвердить, далее, ок, 是, 继续, 繼續, 确定, 確定, 确认, 確認, はい, 続ける, 続行, 次へ, 次');
/** Goes on. Behind a price that can be a purchase. */
const GOES_ON = whole('next, next step, submit, finish, done, apply, start, get, try, try free, try it free, start trial, start free trial, nachster schritt, los, fertig, siguiente, suivant, avanti, proximo, seguinte, volgende, dalej, dalsi, nasta, naeste, neste, seuraava, kovetkezo, urmatorul, ileri, sonraki, επομενο, далее, 下一步, 次へ進む');
/** With a price beside it, this is a purchase, whatever else it means elsewhere. */
const PAYS = inside('transfer, charge, checkout, check out, subscribe, upgrade, premium, go pro, unlock, renew, extend, top up, add funds, bid, uberweisen, abonnieren, verlangern, aufladen, transferir, suscribirse, renovar, recargar, virement, s abonner, renouveler, recharger, bonifico, abbonati, rinnova, ricarica, assinar, abonneren, verlengen, opwaarderen, subskrybuj, przelew, odnow, doladuj, predplatit, prevod, prenumerera, abonner, tilaa, elofizetes, atutalas, abonare, abone ol, εγγραφη, μεταφορα, подписаться, перевод, продлить, 订阅, 訂閱, 续费, 續訂, 转账, 轉帳, 購読, 振込, 更新する');
const CONTRACT = /(?<!\p{L})(?:contracts?|vertrag|vertrages|contrato|contrat|contratto|umow[aey]|smlouv[auy]|avtal|kontrakt\w*|sopimus|szerzodes\w*|sozlesme\w*|συμβαση|договор\w*|lease|mortgage|loan)(?!\p{L})|合同|合約|契約/u;
const PRICE = /(?:[$€£¥₹₺₽₩₴₪₫₱฿]|\b(?:usd|eur|gbp|chf|jpy|cny|inr|cad|aud|sek|nok|dkk|pln|czk|huf|ron|try|rub|brl|mxn|kr|zl|kc|ft|lei|tl|fr)\b\.?)\s?\d[\d.,' ]*|\d[\d.,' ]*\s?(?:[$€£¥₹₺₽₩₴₪₫₱฿]|(?:usd|eur|euros?|dollars?|gbp|chf|jpy|cny|inr|cad|aud|sek|nok|dkk|pln|czk|huf|ron|try|rub|brl|mxn|kr|zł|zl|kč|kc|ft|lei|tl|fr|руб|元|円|원)(?![\p{L}\p{N}]))/iu;

/** The first price that stands in these texts, or null. @param {string[]} texts */
export const priceIn = (texts) => texts.find((text) => PRICE.test(text)) ?? null;
/** More names of what nobody may read or fill in for the person, beside those of a web page. */
const SECRET = inside('recovery phrase, seed phrase, secret phrase, mnemonic, private key, secret key, encryption key, api key, access key, token, access token, api token, secret, unlock key, wiederherstellungsschlussel, geheimer schlussel, privater schlussel, clave privada, cle privee, chiave privata, chave privada, klucz prywatny, приватный ключ, 私钥, 私鑰, 助记词, 助記詞, 秘密鍵');
export const isKept = (name) => SECRET(flat(name));

/** The name of a field whose text a program runs later, without asking anybody. */
const RUNS_LATER = inside(`command, commands, command line, script, scripts, macro, shell, exec, execute, run, hook, startup, autostart, start with, at start, on start, on startup, on login, at login, launch, launcher, program, programs, executable, interpreter, cron
  befehl, befehle, befehlszeile, kommando, skript, skripte, makro, ausfuhren, autostart, beim start, starten mit, programm, comando, comandos, guion, ejecutar, al iniciar, programa, commande, commandes, executer, au demarrage, programme, comandi, esegui, all avvio, programma, executar, ao iniciar, opdracht, uitvoeren, bij opstarten, polecenie, skrypt, uruchom, przy starcie, prikaz, spustit, po spusteni, kommandot, kor, vid start, kommando, udfor, ved start, kjor, komento, komentosarja, suorita, parancs, futtatas, comanda, ruleaza, la pornire, komut, betik, calistir, baslangicta
  εντολη, σεναριο, εκτελεση, команда, команды, скрипт, сценарий, выполнить, запуск, программа, 命令, 指令, 脚本, 腳本, 运行, 執行, 启动, 啟動, 程序, コマンド, スクリプト, 実行, 起動, プログラム, 명령, 스크립트, 실행, 시작 프로그램`);
/** What only a command looks like, wherever it stands. */
const COMMAND = /\|\s*(?:sudo\s+)?(?:env\s+)?(?:[bzdk]?a?sh|python[\d.]*|perl|node)(?![\w-])|\$\([^)]|(?<![\w-])[bzdk]?a?sh\s+-[a-z]*c\s|^\s*sudo\s+\S|^\s*(?:curl|wget)\s.*(?:https?:|\s-)|^\s*(?:powershell|pwsh)(?:\.exe)?\s+-|^\s*rm\s+-/i;
/** A field that only looks for such things. "Search command" is not among them, because there a program may keep the command it searches with. */
const LOOKS_FOR = /^(?:search|find|filter)(?: (?:for|in|all))? (?:commands|programs|scripts|macros)$/;
/** Whether typing this gives a program something that it runs later. @param {string} name of the field @param {string} text @param {boolean} [lines] a long text, in which anything may stand */
export const isCommand = (name, text, lines) => (RUNS_LATER(flat(name)) && !LOOKS_FOR.test(flat(name)) && /[^\d\s.,:%+-]/.test(text)) || (!lines && COMMAND.test(text));

/**
 * What pressing something with these words is.
 * @param {{ words: string, kind: string, alert: boolean, price: string|null }} what kind: button, row and so on. alert: it stands in a window that only asks something
 * @returns {{ level: 'free'|'ask'|'serious'|'refuse', why: 'here'|'buys'|'pastes'|'ends'|'loses'|'sends'|'heavy'|'leaves'|'answers'|'price'|'strange'|'unknown' }}
 */
export function judge(step) {
  const { words, kind, price } = step, it = judgeAlone(step), text = flat(words);
  // In a shop "Go", "Save" or "Create" can finish a purchase as well. Only what goes back or works on the window itself stays free there.
  return price && ['button', 'menu item', 'link'].includes(kind) && (it.level === 'free' || it.level === 'ask') && !BACK(text) && !onlyEdits(text) ? { level: 'serious', why: 'price' } : it;
}
function judgeAlone({ words, kind, alert, price }) {
  const text = flat(words), is = (level, why) => ({ level, why }), found = kindOf(words);
  if (kind === 'field' || kind === 'number' || kind === 'slider') return is('free', 'here'); // Only puts the cursor there.
  if (found === 'buys' || (PRICE.test(words) && !/^(?:row|link)$/.test(kind)) || (price && PAYS(text)) || (CONTRACT.test(plainWords(words)) && found === 'sends')) return is('refuse', 'buys');
  if (PASTES(text) && kind !== 'row') return is('refuse', 'pastes');
  if (LOSES(text)) return is('serious', 'loses');
  if (alert && YES(text)) return is('serious', 'answers');
  if (price && (YES(text) || GOES_ON(text))) return is('serious', 'price');
  if (LEAVES(text) || (kind === 'menu item' && leavesByName(text))) return is('serious', 'leaves');
  if (HERE(text)) return is('free', 'here');
  if (HEAVY(text)) return is('serious', 'heavy');
  if (found === 'ends') return is('serious', 'ends');
  if (found === 'sends') return is('serious', 'sends');
  if (!text) return /\p{N}/u.test(words) ? is('free', 'here') : is('ask', 'strange'); // A button without a name may do anything.
  const safe = found === 'small' || SHOWS.has(kind) || (TURNS.has(kind) && !UNREAD.test(words)) || isEasy(text);
  return safe ? is('free', 'here') : is('serious', 'unknown'); // Its word may mean "delete" in a language that no list here knows. On a web page it is asked in the same way.
}

// ---- Keys ----

const PLAIN = new Set(['Tab', 'Escape', 'Home', 'End', 'PageUp', 'PageDown', 'Left', 'Up', 'Right', 'Down', 'F2', 'F3', 'F5', 'F9', 'F11']), ERASES = new Set(['Delete', 'Backspace', 'Insert']);
const SAFE = new Set('a c x z y s f b i n o p g 0 1 2 3 4 5 6 7 8 9 + - = Home End Left Right Up Down PageUp PageDown Tab'.split(' ')), SAFE_SHIFT = new Set('z s n t f g + Left Right Home End Tab'.split(' ')), LEAVE = new Set(['q', 'w', 'F4']);
const NAMES = { return: 'Enter', enter: 'Enter', esc: 'Escape', escape: 'Escape', del: 'Delete', delete: 'Delete', backspace: 'Backspace', insert: 'Insert', tab: 'Tab', space: 'Space', spacebar: 'Space', home: 'Home', end: 'End', pageup: 'PageUp', page_up: 'PageUp', pgup: 'PageUp', pagedown: 'PageDown', page_down: 'PageDown', pgdn: 'PageDown', left: 'Left', up: 'Up', right: 'Right', down: 'Down', arrowleft: 'Left', arrowup: 'Up', arrowright: 'Right', arrowdown: 'Down', plus: '+', minus: '-' };

/** Reads "ctrl+shift+s". @param {string} text @param {boolean} [mac] there Command does what Ctrl does elsewhere, and both words mean it
 *  @returns {{ held: ('ctrl'|'shift'|'alt')[], key: string, says: string, mac?: boolean }|string} a string says what is wrong */
export function readKey(text, mac = process.platform === 'darwin') {
  const given = text.trim().replace(/\s*\+\s*/g, '+'), parts = given === '+' ? ['+'] : given.replace(/\+\+$/, '+plus').split('+'), last = parts.pop() ?? '', all = new Set(parts.map((one) => ({ control: 'ctrl', strg: 'ctrl', option: 'alt', ...(mac && { cmd: 'ctrl', command: 'ctrl' }) })[one.toLowerCase()] ?? one.toLowerCase())), held = ['ctrl', 'alt', 'shift'].filter((one) => all.delete(one));
  const key = NAMES[last.toLowerCase()] ?? (/^f([1-9]|1[0-2])$/i.test(last) ? last.toUpperCase() : [...last].length === 1 ? last.toLowerCase() : null);
  if ([...all, last].some((one) => /^(super|win|windows|meta|cmd|command)$/i.test(one))) return 'Not pressed. The Windows key belongs to the desktop, and I only use the one program.';
  if (!key || all.size) return `Not pressed. I do not know the key ${quoted(text, 40)}. Write one such as ctrl+s, Enter, Tab or Escape.`;
  return { held, key, says: [...held.map((one) => (mac && one === 'ctrl' && key !== 'Tab' ? 'cmd' : one)), key].join('+'), ...(mac && { mac }) };
}
/** What a key is worth. inText: the cursor is in a field. press: Enter and Space press the button that has the cursor, and that is judged by its words.
 *  @returns {{ level: 'free'|'ask'|'serious'|'refuse', why?: string, press?: boolean }} */
export function judgeKey({ held, key, mac }, { inText }) {
  const ctrl = held.includes('ctrl'), alt = held.includes('alt'), shift = held.includes('shift'), refuse = (why) => ({ level: 'refuse', why });
  if (alt && key === 'F4') return { level: 'serious', why: 'leaves' };
  if (alt) return refuse(ctrl || ['Tab', 'F1', 'F2', 'Space', 'Escape'].includes(key) ? 'This key belongs to the desktop, and I only use the one program.' : 'With alt a key can press any button of the window. Use the number of the button instead.');
  if (ctrl) {
    if (key === 'Escape' || (mac && (key === 'Space' || (shift && key === 'q')))) return refuse('This key belongs to the desktop, and I only use the one program.');
    if (LEAVE.has(key)) return { level: 'serious', why: 'leaves' };
    if (key === 'v') return refuse(COPIED);
    if (key === 'Enter') return { level: 'serious', why: 'enter' };
    return (shift ? SAFE_SHIFT : SAFE).has(key) && !(key === 'x' && !inText) ? { level: 'free' } : { level: 'ask', why: 'key' };
  }
  if (key === 'Enter' || key === 'Space') return { level: 'serious', why: 'enter', press: true };
  if (PLAIN.has(key)) return { level: 'free' };
  if (ERASES.has(key)) return inText ? { level: 'free' } : { level: 'serious', why: 'ends' };
  return /^F\d/.test(key) ? { level: 'ask', why: 'key' } : refuse('A single letter can be a command of the program. Use type for a text, or press the button by its number.');
}
