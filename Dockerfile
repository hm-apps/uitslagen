FROM nginx:alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY index.html app.js style.css /usr/share/nginx/html/
COPY data /usr/share/nginx/html/data
COPY vendor /usr/share/nginx/html/vendor
EXPOSE 80
