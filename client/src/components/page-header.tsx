export default function PageHeader() {
  return (
    <div className="text-center mb-8">
      <h2 className="text-2xl sm:text-3xl font-bold text-gray-900 mb-2">Webpage Optimization Tool</h2>
      <p className="text-gray-600 max-w-2xl mx-auto">
        Analyze and optimize webpages by concatenating and minifying CSS and JavaScript,
        reducing HTTP requests and improving load times.
      </p>
    </div>
  );
}
