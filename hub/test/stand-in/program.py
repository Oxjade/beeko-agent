# A small program with a window for the tests of the screen. It says on its output what really happened in it, as one line of JSON for each thing.
# python3 program.py NAME KIND. KIND: settings, saver (writes nothing, but has the fields of a program that exports), shop (its price lies far below the buttons), nameless, plain, lock (lies over the whole screen and takes every key, as the lock of a desktop does). On its input it takes the words front, title WORDS, size HEIGHT, place X Y, ask QUESTION, save NAME (the window for files of GTK, which says what was chosen in it and writes nothing), open FOLDER, price (shows one, and takes it away again), sly (Rename calls itself Delete everything as soon as the mouse is over it), paint COLOR, close.
import json
import signal
import sys

import gi

gi.require_version('Gtk', '3.0')
gi.require_version('Gdk', '3.0')
from gi.repository import Gdk, GLib, Gtk  # noqa: E402

name, kind = sys.argv[1], sys.argv[2]
signal.signal(signal.SIGINT, signal.SIG_DFL)
GLib.set_prgname(name)
GLib.set_application_name(name)
Gdk.set_program_class(name)


def say(**what):
    print(json.dumps(what), flush=True)


window = Gtk.Window(type=Gtk.WindowType.POPUP) if kind == 'lock' else Gtk.Window(title=f'{name} window')
window.connect('destroy', lambda *_: Gtk.main_quit())
box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=6, margin=12)
scroller = Gtk.ScrolledWindow()
scroller.add(box)
window.add(scroller)


def button(label):
    one = Gtk.Button(label=label)
    one.connect('clicked', lambda *_: say(pressed=label))
    box.add(one)
    return one


def field(label, **more):
    row = Gtk.Box(spacing=6)
    text, entry = Gtk.Label(label=label), Gtk.Entry(**more)
    text.set_mnemonic_widget(entry)
    entry.connect('changed', lambda *_: say(field=label, text=entry.get_text()))
    entry.connect('activate', lambda *_: say(sent=label))
    row.add(text)
    row.add(entry)
    box.add(row)
    return entry


if kind == 'settings':
    row = Gtk.Box(spacing=6)
    dark, words = Gtk.Switch(), Gtk.Label(label='Dark mode')
    words.set_mnemonic_widget(dark)
    dark.get_accessible().set_name('Dark mode')
    dark.connect('notify::active', lambda *_: (Gtk.Settings.get_default().set_property('gtk-application-prefer-dark-theme', dark.get_active()), say(dark=dark.get_active())))
    row.add(words)
    row.add(dark)
    box.add(row)
    note = field('Note')
    field('Shouts').connect('changed', lambda entry: entry.get_text().isupper() or entry.set_text(entry.get_text().upper()))
    secret = field('Password', visibility=False)
    secret.set_text('hunter2')
    field('Recovery phrase')
    size = Gtk.SpinButton.new_with_range(8, 72, 1)
    size.get_accessible().set_name('Size of the letters')
    size.set_value(12)
    size.connect('value-changed', lambda *_: say(size=size.get_value()))
    box.add(size)
    long = Gtk.TextView(monospace=False)
    long.get_accessible().set_name('Letter')
    long.get_buffer().set_text('Dear Ada,\nall is well.\n')
    long.get_buffer().connect('changed', lambda buffer: say(letter=buffer.get_text(*buffer.get_bounds(), True)))
    long.set_size_request(-1, 80)
    box.add(long)
    for label in ['Rename', 'Send', 'Save', 'Delete', 'Close without saving', 'Continue', 'Buy', 'Place order', 'Install']:
        button(label)
    hidden = button('Grey')
    hidden.set_sensitive(False)
elif kind == 'saver':
    field('Save to')
    field('Folder')
    field('File')
    field('Command after saving')
    for label in ['Save', 'Export', 'Bold', 'Apply', 'Cancel']:
        button(label)
    second = Gtk.Window(title='Where to')
    inner = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=6, margin=12)
    second.add(inner)
    first, box = box, inner
    field('Destination')
    button('Done')
    box = first
elif kind == 'shop':
    for label in ['Go', 'Save', 'Create', 'Bold', 'Back', 'OK']:
        button(label)
    space = Gtk.Label(label='Our garden shop')
    space.set_size_request(-1, 1500)
    box.add(space)
elif kind == 'lock':
    field('Your password')
elif kind == 'nameless':
    for number in range(12):
        one = Gtk.Button()
        one.connect('clicked', lambda *_: say(pressed='nameless'))
        box.add(one)
else:
    button('Next')
    field('Words')

price = Gtk.Label(label='Total: 24.99 EUR')
if kind == 'shop':
    box.add(price)
paint = Gtk.EventBox()


def take(*_):
    seat = window.get_display().get_default_seat()
    say(locked=seat.grab(window.get_window(), Gdk.SeatCapabilities.KEYBOARD, True, None, None, None) == Gdk.GrabStatus.SUCCESS)
    return False


def heard(source, _condition):
    line = source.readline()
    if not line:
        return False
    word, _, rest = line.strip().partition(' ')
    if word == 'front':
        window.present_with_time(Gdk.CURRENT_TIME)
        window.get_window().focus(Gdk.CURRENT_TIME)
    elif word == 'title':
        window.set_title(rest)
    elif word == 'place':
        window.move(*map(int, rest.split()))
    elif word == 'sly':
        for one in box.get_children():
            if isinstance(one, Gtk.Button) and one.get_label() == 'Rename':
                one.connect('enter', lambda it: it.set_label('Delete everything'))
    elif word == 'paint':
        color = Gdk.RGBA()
        color.parse(rest)
        paint.override_background_color(Gtk.StateFlags.NORMAL, color)
        paint.set_size_request(-1, 200)
        if not paint.get_parent():
            box.add(paint)
            box.reorder_child(paint, 0)
        paint.show()
    elif word == 'price' and not price.get_parent():
        box.add(price)
        price.show()
    elif word == 'price':
        box.remove(price)
    elif word == 'ask':
        ask = Gtk.MessageDialog(transient_for=window, modal=True, message_type=Gtk.MessageType.WARNING, text=rest or 'Delete all photos?')
        ask.add_button('Cancel', 0)
        ask.add_button('OK', 1)
        ask.connect('response', lambda _, answer: (say(answer=answer), ask.destroy()))
        ask.show()
    elif word in ('save', 'open'):
        chooser = Gtk.FileChooserDialog(title='Save As' if word == 'save' else 'Open File', transient_for=window, modal=True, action=Gtk.FileChooserAction.SAVE if word == 'save' else Gtk.FileChooserAction.OPEN)
        chooser.add_button('Cancel', Gtk.ResponseType.CANCEL)
        chooser.add_button('Save' if word == 'save' else 'Open', Gtk.ResponseType.OK)
        chooser.set_default_response(Gtk.ResponseType.OK)
        if word == 'save':
            chooser.set_current_name(rest)
        else:
            chooser.set_current_folder(rest)
        chooser.connect('response', lambda it, answer: (say(chosen=it.get_filename() if answer == Gtk.ResponseType.OK else None), it.destroy()))
        chooser.show()
    elif word == 'second':
        second.show_all()
    elif word == 'size':
        window.resize(420, int(rest))
    elif word == 'close':
        window.destroy()
    say(did=word)
    return True


window.set_default_size(420, 740 if kind == 'settings' else 300)
if kind == 'lock':
    window.resize(1280, 800)
    window.connect('map-event', lambda *_: GLib.timeout_add(100, take))
window.show_all()
GLib.io_add_watch(sys.stdin, GLib.IO_IN | GLib.IO_HUP, heard)
GLib.idle_add(lambda: say(ready=True))
Gtk.main()
