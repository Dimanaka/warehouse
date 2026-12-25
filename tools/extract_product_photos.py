"""Вилучення вбудованого зображення з PDF. Залежність: pip install pymupdf."""

import argparse
from pathlib import Path

import pymupdf


def images(document):
    for page in document:
        for block in page.get_text("dict", flags=pymupdf.TEXT_PRESERVE_IMAGES)["blocks"]:
            if block["type"] == 1:
                yield page.number + 1, block


def save_image(pdf, document, number):
    for index, (_, block) in enumerate(images(document), 1):
        if index != number:
            continue
        folder = pdf.with_suffix("")
        folder.mkdir(exist_ok=True)
        data, ext = block["image"], block["ext"]
        if block.get("mask"):
            base = pymupdf.Pixmap(data)
            mask = pymupdf.Pixmap(block["mask"])
            data = pymupdf.Pixmap(base, mask).tobytes("png")
            ext = "png"
        output = folder / f"image_{number}.{ext}"
        if output.exists() and output.read_bytes() == data:
            return output
        with output.open("xb") as stream:
            stream.write(data)
        return output
    raise ValueError(f"Зображення №{number} не знайдено.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("pdf", type=Path, help="Шлях до PDF або каталогу з PDF")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--image", type=int, help="Номер зображення від 1")
    mode.add_argument("--list", action="store_true", help="Лише показати список")
    args = parser.parse_args()
    if args.pdf.is_dir():
        if args.list or args.image is None:
            parser.error("Для каталогу вкажіть номер зображення, наприклад --image 2.")
        files = sorted(args.pdf.glob("*.pdf"))
        if not files:
            parser.error("У каталозі немає PDF-файлів.")
        failed = 0
        for pdf in files:
            try:
                with pymupdf.open(str(pdf)) as document:
                    if document.needs_pass:
                        raise ValueError("PDF захищено паролем.")
                    print("Збережено:", save_image(pdf, document, args.image))
            except (OSError, ValueError, RuntimeError) as error:
                print(f"{pdf}: {error}")
                failed += 1
        if failed:
            parser.exit(1, f"Не вдалося обробити файлів: {failed}\n")
        return
    try:
        if args.pdf.suffix.lower() != ".pdf" or not args.pdf.is_file():
            raise ValueError("Вкажіть наявний PDF-файл.")
        with pymupdf.open(str(args.pdf)) as document:
            if document.needs_pass:
                raise ValueError("PDF захищено паролем.")
            number = args.image
            if number is None:
                count = 0
                for count, (page, block) in enumerate(images(document), 1):
                    print(f"{count}. Сторінка {page}, {block['width']}x{block['height']}, {block['ext']}")
                if not count:
                    raise ValueError("У PDF немає вбудованих растрових зображень.")
                if args.list:
                    return
                number = int(input("Введіть номер зображення: "))
            print("Збережено:", save_image(args.pdf, document, number))
    except (OSError, ValueError, RuntimeError, EOFError) as error:
        parser.error(str(error))


if __name__ == "__main__":
    main()
