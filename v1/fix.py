import re

with open("index.html", "r") as f:
    content = f.read()

# Fix \` to `
content = content.replace("\\`", "`")

# Fix \${ to ${
content = content.replace("\\${", "${")

with open("index.html", "w") as f:
    f.write(content)

print("Done")
