import os
import re

with open('v2/index.html', 'r', encoding='utf-8') as f:
    content = f.read()

# Extract CSS
css_match = re.search(r'<style>(.*?)</style>', content, re.DOTALL)
css = css_match.group(1).strip() if css_match else ""
os.makedirs('v2/css', exist_ok=True)
with open('v2/css/style.css', 'w', encoding='utf-8') as f:
    f.write(css)

# Extract JS
js_match = re.search(r'<script>(.*?)</script>', content, re.DOTALL)
js = js_match.group(1) if js_match else ""

# We'll put all JS into v2/js/app.js initially, then split it.
os.makedirs('v2/js', exist_ok=True)

# Generate index.html
new_html = re.sub(r'<style>.*?</style>', '<link rel="stylesheet" href="css/style.css">', content, flags=re.DOTALL)
new_html = re.sub(r'<script>.*?</script>', 
    '<script src="js/scene1.js"></script>\n    <script src="js/scene2.js"></script>\n    <script src="js/scene3.js"></script>\n    <script src="js/app.js"></script>', 
    new_html, flags=re.DOTALL)

with open('v2/index.html', 'w', encoding='utf-8') as f:
    f.write(new_html)

# Now let's carefully split JS.
def extract_func(name, text):
    start = text.find(f'function {name}()')
    if start == -1: return "", text
    brace_count = 0
    in_function = False
    for i in range(start, len(text)):
        if text[i] == '{':
            in_function = True
            brace_count += 1
        elif text[i] == '}':
            brace_count -= 1
            if in_function and brace_count == 0:
                func_str = text[start:i+1]
                # remove func_str from text
                new_text = text[:start] + text[i+1:]
                return func_str, new_text
    return "", text

scene1_fn, js = extract_func('drawSceneCardShuffle', js)
scene2_fn, js = extract_func('drawSceneIncense', js)
scene3_fn, js = extract_func('drawSceneBell', js)

with open('v2/js/scene1.js', 'w', encoding='utf-8') as f:
    f.write(scene1_fn)
with open('v2/js/scene2.js', 'w', encoding='utf-8') as f:
    f.write(scene2_fn)
with open('v2/js/scene3.js', 'w', encoding='utf-8') as f:
    f.write(scene3_fn)

# The rest goes to app.js
with open('v2/js/app.js', 'w', encoding='utf-8') as f:
    f.write(js.strip())

