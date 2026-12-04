"""Bounded, values-only legacy XLS extraction. Install xlrd in a private venv."""
import json
import resource
import struct
import sys

resource.setrlimit(resource.RLIMIT_AS, (512 * 1024 * 1024, 512 * 1024 * 1024))

try:
    import xlrd
except ImportError:
    sys.stderr.write("xlrd is required; set XLS_PYTHON to a private virtualenv Python with xlrd installed.\n")
    sys.exit(1)

try:
    # xlrd exposes cached formula results. Reject formulas rather than treating a stale result as source money.
    from xlrd.compdoc import CompDoc
    with open(sys.argv[1], "rb") as source:
        container = CompDoc(source.read())
    stream = container.get_named_stream("Workbook") or container.get_named_stream("Book")
    if not stream:
        raise ValueError("Spreadsheet workbook stream is missing")
    offset = 0
    while offset + 4 <= len(stream):
        record, length = struct.unpack_from("<HH", stream, offset)
        if record in (0x0006, 0x0206, 0x0406):
            raise ValueError("Formula cells require a values-only export")
        if offset + 4 + length > len(stream):
            raise ValueError("Spreadsheet record is truncated")
        offset += 4 + length
    book = xlrd.open_workbook(sys.argv[1], on_demand=True)
    sheets = [book.sheet_by_index(index) for index in range(book.nsheets) if book.sheet_by_index(index).nrows]
    if len(sheets) != 1:
        raise ValueError("Use exactly one nonempty worksheet")
    sheet = sheets[0]
    if sheet.nrows > 5001 or sheet.ncols > 64:
        raise ValueError("Spreadsheet limit exceeded")
    rows = []
    for row_index in range(sheet.nrows):
        values = []
        for cell in sheet.row(row_index):
            if cell.ctype == xlrd.XL_CELL_DATE:
                value = xlrd.xldate_as_datetime(cell.value, book.datemode).date().isoformat()
            elif cell.ctype == xlrd.XL_CELL_ERROR:
                raise ValueError("Spreadsheet contains error cells")
            elif cell.ctype == xlrd.XL_CELL_NUMBER:
                value = str(int(cell.value)) if cell.value.is_integer() else str(cell.value)
            else:
                value = str(cell.value)
            values.append(value)
        rows.append(values)
    output = json.dumps({"rows": rows})
    if len(output) > 1_000_000:
        raise ValueError("Spreadsheet text limit exceeded")
    sys.stdout.write(output)
except Exception as error:
    sys.stderr.write(str(error)[:200] + "\n")
    sys.exit(1)
